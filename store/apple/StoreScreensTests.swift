#if os(iOS)
import LocalAuthentication
import ObjectiveC
import PDFKit
import SwiftUI
import XCTest
@testable import Vayad

/// Shows the real app with a made-up business, one screen at a time, while `capture.sh` photographs the simulator.
/// The script copies this file into the test target. It isn't part of the app or of its usual checks.
@MainActor final class StoreScreensTests: XCTestCase {
    private struct Vault: SessionVault {
        let person: UUID
        let holdsSession = true
        func save(_ session: SavedSession) -> Bool { true }
        func open(_ context: LAContext?) async throws -> SavedSession? {
            SavedSession(refreshToken: "store", person: person, appleIdentifier: nil)
        }
        func erase() {}
    }
    /// The simulator has no Apple Intelligence. This returns what it reads from the same sentence.
    private struct Reader: InvoiceReading {
        let isReady = true
        func read(_ text: String) async throws -> RawInvoice {
            RawInvoice(client: "Dirk", items: [.init(description: "design", quantity: "3", unit: "hours", price: "1,500")])
        }
    }

    /// The made-up figures did not load: a request found another way out than `Replies`.
    private struct NoFigures: Error {}

    private let person = UUID()
    private var folder: URL!
    private var account: NativeAccount!
    private var draft: DraftStore!
    private let suite = "vayad-store." + UUID().uuidString

    private func signIn(premium: Bool) async throws {
        let path = try XCTUnwrap(ProcessInfo.processInfo.environment["STORE_FOLDER"], "Run this with store/apple/capture.sh")
        folder = URL(fileURLWithPath: path)
        try Replies.answerEverything(in: folder, premium: premium)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let grant = AccountService.Grant(access_token: "store", expiresAt: Date().addingTimeInterval(3600),
                                         user: .init(id: person, email: "hello@example.com", factors: nil), refresh_token: "store")
        let owed = OwedStore(file: OwedFile(folder: nil), defaults: defaults)
        owed.showsAmounts = true
        account = NativeAccount(vault: Vault(person: person), slots: AccountSlots(defaults: defaults),
                                checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in premium }),
                                owed: owed, notices: NoticeStore(defaults: defaults))
        await account.resume()
        XCTAssertNotNil(account.grant)
        account.setupOffered = true
        XCTAssertEqual(account.premium, premium)
        if premium {
            await account.refreshOwed()
            await account.refreshNotices()
            guard case .ready = account.owed.state, case .ready = account.notices.state else { throw NoFigures() }
        }
        draft = DraftStore(grant: grant, chats: ChatStore(reader: Reader()))
        draft.senderName = "NasrinAI Software Development"
    }

    override func tearDown() async throws {
        draft?.cancel()
        UserDefaults().removePersistentDomain(forName: suite)
    }

    func testStoreScreens() async throws {
        try await signIn(premium: false)
        let file = try Data(contentsOf: folder.appending(path: "invoice.json"))
        let invoice = try JSONDecoder().decode(DraftContent.self, from: file)
        draft.replace(with: DraftForm(invoice))
        let id = try XCTUnwrap(draft.lines.first?.id)
        XCTAssertFalse(draft.premium)
        XCTAssertEqual(draft.content.draft_number, "INV-0104")
        try await photograph("invoice", NavigationStack { EditorView() }, needs: "/api/v1/draft/invoice-totals")
        guard case .ready(let totals) = draft.totals else { throw NoFigures() }
        XCTAssertEqual(totals.total, "10000.00")
        try await photograph("preview", NavigationStack { ReviewView() }, needs: "/api/v1/templates/VAY-001/draft.pdf")
        try await photograph("line", NavigationStack { LineEditor(id, fresh: false) { _ in } })
        try await photograph("dates", NavigationStack { DatesPage() })
        try await photograph("import", NavigationStack { ImportItems { _ in } })
        try await photograph("number", NavigationStack { NumberPage() })
        try await photograph("sender", NavigationStack { SenderPage() })
        try await photograph("invoice-dark", dark: true, NavigationStack { EditorView() })
    }

    // Only the native design grid is exported, separately from the Free gallery.
    func testPremiumJourneys() async throws {
        try await signIn(premium: true)
        try await writeTheInvoice()
        // Resume the populated invoice after unlocking. Starting another invoice
        // deliberately offers to replace it, which would cover the next pictures too.
        // Pictures that need a request come first and share one window: a closed window can still take the next request.
        AppRouter.shared.open(.openInvoice)
        let window = try show(ready(Unlocking { self.app }))
        try await shoot("invoice-after-unlock", window, needsSheet: true)
        AppRouter.shared.open(.notices)
        try await shoot("notices", window)
        AppRouter.shared.open(.client("River Lane Studio"))
        try await shoot("client", window, needs: "/api/v1/personal/clients/")
        AppRouter.shared.open(.openInvoice)
        try await Task.sleep(for: .seconds(2.5))
        try Self.scrollToEnd(XCTUnwrap(window.rootViewController?.presentedViewController?.view))
        try await shoot("premium-invoice", window, needsSheet: true)
        close(window)

        try await photograph("home", app)
        try await photograph("home-dark", dark: true, app)
        try await photograph("design-carousel", app) { window in try Self.select(tab: 2, in: window) }
        // The tab opens on Standard. Use the same See all component as TemplatesView
        // to show the paid choices, just as InvoiceScreensTests does for layout review.
        let choices = DesignChoice.all(mine: [], collection: draft.designs)
        XCTAssertEqual(choices.count, 9, "The store panel needs Standard and eight bundled designs")
        let standard = try XCTUnwrap(choices.first)
        XCTAssertNil(standard.design)
        let page = PaperContent.sample(seller: draft.senderName)
        try await photograph("designs", NavigationStack {
            ScrollView {
                DesignGrid(choices: choices, used: standard.id, content: page, background: "", premium: account.premium) { _ in }
                    .padding(16)
            }
            .background { WeatherBackground() }
            .navigationTitle("Templates")
        })
        // Vayad reads the reminders again only while it is in front, and a window made by a test never says so.
        try await photograph("automation", app.environment(\.scenePhase, .active)) { window in try Self.select(tab: 3, in: window) }
        try await photograph("widget-settings", app.sheet(isPresented: .constant(true)) {
            NavigationStack { WidgetSettingsView(owed: self.account.owed, premium: true) }
        })
        try await photograph("widgets", WidgetBoard(report: account.owed.state))
        let chat = ChatSheet { _ in }.environment(draft).environment(account)
        try await photograph("chat", app.sheet(isPresented: .constant(true)) { chat })
    }

    /// The same steps as in the chat: the sentence, the reading, then the invoice.
    private func writeTheInvoice() async throws {
        draft.chats.send("Invoice Dirk 3 hours of design at 1,500, due in 14 days")
        var idea: InvoiceIdea?
        for _ in 0..<50 where idea == nil {
            try await Task.sleep(for: .milliseconds(100))
            if case .invoice(let found) = draft.chats.current.messages.last?.card { idea = found }
        }
        draft.fill(try XCTUnwrap(idea, "No invoice to review"))
        draft.clientName = "Dirk"
        draft.lines[0].description = "Web design"
        draft.lines += [DraftLine(description: "Landing page", quantity: "1", unit: "set", unitPrice: "3500.00"),
                        DraftLine(description: "Website care", quantity: "2", unit: "months", unitPrice: "1000.00")]
        // The reminder dates in world.py count from an invoice with these terms.
        XCTAssertEqual(draft.termsDays, 14)
    }

    /// The whole app, signed in: the same view that the app shows after Face ID.
    private var app: some View { ready(RootView()) }
    private func ready(_ view: some View) -> some View { view.environment(draft).environment(account).environment(DeviceAppLock()) }

    /// A picture in a window of its own.
    private func photograph(_ name: String, dark: Bool = false, _ view: some View, needs path: String? = nil,
                            arrange: (UIWindow) throws -> Void = { _ in }) async throws {
        let window = try show(ready(view))
        defer { close(window) }
        window.overrideUserInterfaceStyle = dark ? .dark : .light
        try await Task.sleep(for: .seconds(1.5))
        try arrange(window)
        try await shoot(name, window, needs: path)
    }

    /// Only the simulator's own screenshot has the status bar and the system's glass, so the script takes the picture.
    /// `path` is a request that only the right screen makes.
    private func shoot(_ name: String, _ window: UIWindow, needs path: String? = nil, needsSheet: Bool = false) async throws {
        if let path { for _ in 0..<80 where !Replies.wasAsked(for: path) { try await Task.sleep(for: .milliseconds(250)) } }
        try await Task.sleep(for: .seconds(4))
        let presented = window.rootViewController?.presentedViewController
        if !account.premium {
            XCTAssertNil(presented, "A sheet covers the free screen")
            if name == "preview" {
                func page(in view: UIView) -> PDFView? {
                    view as? PDFView ?? view.subviews.lazy.compactMap { page(in: $0) }.first
                }
                let root = try XCTUnwrap(window.rootViewController?.view)
                let document = try XCTUnwrap(page(in: root)?.document, "The Standard PDF did not appear")
                XCTAssertEqual(document.pageCount, 1)
            }
        }
        if needsSheet {
            let editor = try XCTUnwrap(presented, "\(name) shows no form")
            XCTAssertFalse(editor is UIAlertController, "\(name) shows a confirmation instead of the invoice")
            XCTAssertEqual(draft.lines.count, 3, "\(name) lost the invoice being photographed")
        } else if name == "notices" || name == "client" {
            XCTAssertNil(presented, "\(name) is covered by a sheet or alert")
        }
        if let path { XCTAssertTrue(Replies.wasAsked(for: path), "\(name) shows another screen") }
        let bounds = try XCTUnwrap(window.windowScene).screen.nativeBounds
        let size = "\(Int(bounds.width)) \(Int(bounds.height))"
        try Data(size.utf8).write(to: folder.appending(path: name + ".ready"), options: .atomic)
        let failed = folder.appending(path: name + ".failed")
        let taken = folder.appending(path: name + ".taken")
        // A busy Mac can need minutes for one picture. Going on without it would photograph the wrong screen.
        for _ in 0..<1200 {
            if FileManager.default.fileExists(atPath: taken.path) || FileManager.default.fileExists(atPath: failed.path) { break }
            try await Task.sleep(for: .milliseconds(250))
        }
        _ = try XCTUnwrap(try? Data(contentsOf: taken), "Nobody took the picture of \(name)")
    }

    /// The total and the PDF button are at the end of the form.
    private static func scrollToEnd(_ view: UIView) throws {
        func find(_ view: UIView) -> UIScrollView? { view as? UIScrollView ?? view.subviews.lazy.compactMap(find).first }
        let form = try XCTUnwrap(find(view), "The form was not found")
        let end = form.contentSize.height + form.adjustedContentInset.bottom - form.bounds.height
        form.setContentOffset(CGPoint(x: 0, y: max(end, -form.adjustedContentInset.top)), animated: false)
    }

    private static func select(tab: Int, in window: UIWindow) throws {
        func find(_ controller: UIViewController?) -> UITabBarController? {
            guard let controller else { return nil }
            return controller as? UITabBarController ?? controller.children.lazy.compactMap(find).first
        }
        let tabs = try XCTUnwrap(find(window.rootViewController), "The tab bar was not found")
        tabs.selectedIndex = tab
        if let chosen = tabs.selectedViewController { tabs.delegate?.tabBarController?(tabs, didSelect: chosen) }
    }
}

private struct Unlocking<Content: View>: View {
    @ViewBuilder let content: () -> Content
    @State private var open = false

    var body: some View {
        if open { content() } else { Color.black.task { try? await Task.sleep(for: .seconds(1)); open = true } }
    }
}

/// The widgets at the sizes an iPhone gives them. The artwork script cuts them out.
private struct WidgetBoard: View {
    let report: LoadState<Receivables>

    private var snapshot: OwedSnapshot? {
        guard case .ready(let report) = report, let money = report.money.first else { return nil }
        return OwedSnapshot(premium: true, due: money.due_count, overdue: money.overdue_count, amounts: [
            .init(currency: money.currency, due: Money.format(string: money.due, currency: money.currency),
                  overdue: Money.format(string: money.overdue, currency: money.currency))], savedAt: Date())
    }

    var body: some View {
        VStack(spacing: 40) {
            card(OwedCard(snapshot: snapshot, size: .medium), 332)
            HStack(spacing: 16) { card(OwedCard(snapshot: snapshot), 158); card(NewInvoiceCard(), 158) }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(red: 1, green: 0, blue: 1))
        .ignoresSafeArea()
    }

    private func card(_ content: some View, _ width: CGFloat) -> some View {
        content.padding(16).frame(width: width, height: 158).background(Color(.systemBackground))
    }
}

/// Answers every request inside the test. Nothing reaches a network.
private final class Replies: URLProtocol, @unchecked Sendable {
    nonisolated(unsafe) private static var world: [String: Data] = [:]
    nonisolated(unsafe) private static var asked: Set<String> = []
    private static let lock = NSLock()

    static func wasAsked(for path: String) -> Bool { lock.withLock { asked.contains { $0.hasPrefix(path) } } }

    static func answerEverything(in folder: URL, premium: Bool) throws {
        let file = folder.appending(path: "world.json")
        var object = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? [String: Any])
        if premium {
            var caps = try XCTUnwrap(object["/api/v1/capabilities"] as? [String: Bool])
            caps["premium_designs"] = true
            object["/api/v1/capabilities"] = caps
        }
        var replies = try object.mapValues { try JSONSerialization.data(withJSONObject: $0, options: .fragmentsAllowed) }
        replies["/api/v1/templates/VAY-001/draft.pdf"] = try Data(contentsOf: folder.appending(path: "invoice.pdf"))
        lock.withLock { world = replies; asked = [] }
        _ = swapped
    }

    /// Vayad only makes private sessions. Each new one gets this class as its only way out.
    private static let swapped: Void = {
        let type = URLSessionConfiguration.self
        guard let real = class_getClassMethod(type, #selector(getter: URLSessionConfiguration.ephemeral)),
              let mine = class_getClassMethod(type, #selector(getter: URLSessionConfiguration.answered)) else { return }
        method_exchangeImplementations(real, mine)
    }()

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}
    override func startLoading() {
        guard let url = request.url else { return }
        // A question about one column, or about invoices in one state, has its own reply.
        let about = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { ["select", "state"].contains($0.name) }
        let body = Self.lock.withLock {
            Self.asked.insert(url.path)
            return about.flatMap { Self.world["\(url.path)?\($0.name)=\($0.value ?? "")"] } ?? Self.world[url.path]
        }
        if body == nil { print("No made-up reply for \(url.path)") }
        let response = HTTPURLResponse(url: url, statusCode: body == nil ? 404 : 200, httpVersion: nil,
                                       headerFields: ["Content-Type": url.path.hasSuffix(".pdf") ? "application/pdf" : "application/json"])!
        client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
        client?.urlProtocol(self, didLoad: body ?? Data("{}".utf8))
        client?.urlProtocolDidFinishLoading(self)
    }
    static let classes: [AnyClass] = [Replies.self]
}

private extension URLSessionConfiguration {
    /// After the exchange, this name calls Apple's own version.
    @objc dynamic class var answered: URLSessionConfiguration {
        let configuration = URLSessionConfiguration.answered
        configuration.protocolClasses = Replies.classes
        return configuration
    }
}
#endif

#if os(iOS)
import SwiftUI
import LocalAuthentication
import XCTest
@testable import Vayad

/// The owed section, a client's page, the widgets, the saved sign-in and a sentence turned into an invoice.
/// Every name and figure is made up, and nothing is requested.
@MainActor final class PhoneScreensTests: XCTestCase {
    private struct Reader: InvoiceReading {
        let isReady = true
        func read(_ text: String) async throws -> RawInvoice {
            RawInvoice(client: "Maria", items: [.init(description: "design", quantity: "3", unit: "hours", price: "1,500")])
        }
    }
    private struct Locked: SessionVault {
        let holdsSession = true
        func save(_ session: SavedSession) -> Bool { true }
        func open(_ context: LAContext?) async throws -> SavedSession? { throw LAError(.userCancel) }
        func erase() {}
    }

    private let report = Receivables(
        money: [.init(currency: "PHP", due: "18500.00", overdue: "4500.00", due_count: 3, overdue_count: 1)],
        clients: [.init(id: UUID(), name: "River Lane Studio", currency: "PHP", due: "6000.00", overdue: "4500.00"),
                  .init(id: UUID(), name: "Maria Santos", currency: "PHP", due: "10000.00", overdue: "0.00"),
                  .init(id: nil, name: nil, currency: "PHP", due: "2500.00", overdue: "0.00")])
    private let profile = ClientProfile(
        id: UUID(), name: "River Lane Studio", email: "hello@example.com",
        money: [.init(currency: "PHP", collected: "12000.00", due: "6000.00", overdue: "4500.00")], estimate_count: 3,
        estimates: [.init(id: UUID(), number: "INV-0103", due_date: "2026-12-28", currency: "PHP", total: "6000.00", balance: "6000.00", state: .due),
                    .init(id: UUID(), number: "INV-0102", due_date: "2026-12-10", currency: "PHP", total: "9000.00", balance: "4500.00", state: .overdue),
                    .init(id: UUID(), number: nil, due_date: "2026-11-30", currency: "PHP", total: "7500.00", balance: "0.00", state: .paid)],
        activity: [.init(kind: .payment, at: "2026-12-12T08:00:00Z", label: "INV-0102", currency: "PHP", amount: "4500.00"),
                   .init(kind: .reminder, at: "2026-12-11T08:00:00Z", label: "INV-0102", currency: nil, amount: nil),
                   .init(kind: .saved, at: "2026-12-01T08:00:00Z", label: "INV-0103", currency: "PHP", amount: "6000.00")])

    private func picture(_ name: String, dark: Bool = false, _ view: some View) async throws {
        let window = try show(view)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1))
        save(window, "phone-\(name)")
    }

    /// What was invoiced in the last 30 days, as the service says it.
    private func figures() async -> HomeFigures {
        let figures = HomeFigures()
        let summary = #"{"currencies":[{"currency":"PHP","complete_count":9,"legacy_count":0,"provisional_total":"62400.00"}],"personal_client_count":4}"#
        await figures.loadTotals(ServiceStub.service { _ in .init(body: summary) }, .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                                                                         user: .init(id: UUID(), email: nil, factors: nil)))
        return figures
    }

    func testPhoneScreens() async throws {
        let figures = await self.figures()
        try await picture("owed", NavigationStack {
            MainPage("Home") { MoneyCard(owed: .ready(self.report), figures: figures, retryOwed: {}, retry: {}) }
        })
        try await picture("client", NavigationStack {
            MainPage("Clients") {
                ClientMoney(profile: self.profile)
                ClientRecords(profile: self.profile)
            }
        })
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let owed = OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in throw CancellationError() })
        owed.showsAmounts = true
        try await picture("settings", NavigationStack { WidgetSettingsView(owed: owed, premium: true) })
        try await picture("widgets", Widgets())
        try await picture("widgets-dark", dark: true, Widgets())
        try await picture("unlock", UnlockView().environment(NativeAccount(vault: Locked(), owed: owed)).environment(DeviceAppLock()))
    }

    func testNotificationScreens() async throws {
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let reply = Data(#"""
        {"alerts":[{"estimate_id":"cd000000-0000-4000-8000-000000000001","kind":"overdue","client_id":"cc000000-0000-4000-8000-000000000001",
                    "client_name":"River Lane Studio","number":"INV-0102","currency":"PHP","balance":"4500.00","due_date":"2026-12-10"},
                   {"estimate_id":"cd000000-0000-4000-8000-000000000002","kind":"due_today","client_id":"cc000000-0000-4000-8000-000000000002",
                    "client_name":"Maria Santos","number":"INV-0104","currency":"PHP","balance":"10000.00","due_date":"2026-12-24"},
                   {"estimate_id":"cd000000-0000-4000-8000-000000000003","kind":"due_soon","client_id":null,
                    "client_name":null,"number":"INV-0105","currency":"PHP","balance":"2500.00","due_date":"2026-12-26"}],"more":0}
        """#.utf8)
        let notices = NoticeStore(defaults: defaults, fetch: { _ in reply })
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: UUID(), email: nil, factors: nil))
        await notices.load(grant, premium: true)
        let figures = await self.figures()
        /// Built again for each picture, so the badge follows what has been seen.
        func home() -> some View {
            NavigationStack {
                MainPage("Home") { MoneyCard(owed: .ready(self.report), figures: figures, retryOwed: {}, retry: {}) }.toolbar {
                    ToolbarItemGroup(placement: .primaryAction) {
                        NoticesButton(news: notices.news) {}
                        Button {} label: { Label("Settings", systemImage: "gearshape.fill").symbolRenderingMode(.hierarchical) }
                    }
                }
            }
        }
        XCTAssertEqual(notices.news, 3)
        try await picture("bell", home())
        try await picture("notices", NavigationStack { NoticesView(notices: notices, retry: {}) })
        XCTAssertEqual(notices.news, 0, "Opening the list clears the badge")
        try await picture("bell-seen-dark", dark: true, home())
        let clear = NoticeStore(defaults: defaults, fetch: { _ in Data(#"{"alerts":[],"more":0}"#.utf8) })
        await clear.load(grant, premium: true)
        try await picture("notices-clear", NavigationStack { NoticesView(notices: clear, retry: {}) })
    }

    func testASentenceIsShownAsAnInvoiceToReview() async throws {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)), chats: ChatStore(reader: Reader()))
        defer { draft.cancel() }
        draft.chats.send("Invoice Maria 3 hours of design at 1,500, due in 14 days")
        for _ in 0..<300 where draft.chats.reading { try await Task.sleep(for: .milliseconds(100)) }
        var reviewed: InvoiceIdea?
        try await picture("review", ChatSheet(onNewInvoice: {}, onTemplates: {}, onReview: { reviewed = $0 }).environment(draft))
        guard case .reviewInvoice(let idea) = draft.chats.current.messages.last?.action else { return XCTFail("No invoice to review") }
        XCTAssertNil(reviewed, "Nothing is filled in until the person taps the button")
        draft.fill(idea)
        try await picture("filled", NavigationStack { EditorView() }.environment(draft).environment(NativeAccount(vault: Locked())))
    }
}

/// The cards at the sizes an iPhone gives them, with and without amounts.
private struct Widgets: View {
    private let hidden = OwedSnapshot(premium: true, due: 3, overdue: 1, amounts: nil, savedAt: Date())
    private let shown = OwedSnapshot(premium: true, due: 3, overdue: 1, amounts: [
        .init(currency: "PHP", due: Money.format(string: "18500.00", currency: "PHP"), overdue: Money.format(string: "4500.00", currency: "PHP")),
        .init(currency: "USD", due: Money.format(string: "240.00", currency: "USD"), overdue: nil)
    ], savedAt: Date())
    private let clear = OwedSnapshot(premium: true, due: 0, overdue: 0, amounts: nil, savedAt: Date())

    var body: some View {
        VStack(spacing: 16) {
            HStack(spacing: 16) { card(OwedCard(snapshot: hidden), 158); card(NewInvoiceCard(), 158) }
            card(OwedCard(snapshot: shown, size: .medium), 332)
            HStack(spacing: 16) { card(OwedCard(snapshot: shown), 158); card(OwedCard(snapshot: clear), 158) }
            OwedCard(snapshot: hidden, size: .lockScreen).frame(width: 160, height: 72)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(.systemGray3))
    }

    private func card(_ content: some View, _ width: CGFloat) -> some View {
        content.padding(16).frame(width: width, height: 158).background(Color(.systemBackground), in: RoundedRectangle(cornerRadius: 24, style: .continuous))
    }
}
#endif

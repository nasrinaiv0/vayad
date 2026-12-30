#if os(iOS)
import SwiftUI
import LocalAuthentication
import XCTest
@testable import Vayad

/// The app around the pages: its header, its tabs, search, Aries and the notifications, with a made-up business.
/// The answers come from this file, so nothing is requested.
@MainActor final class ShellScreensTests: XCTestCase {
    /// Holds a sign-in for this test only.
    private struct Pocket: SessionVault {
        let holdsSession = true
        func save(_ session: SavedSession) -> Bool { true }
        func open(_ context: LAContext?) async throws -> SavedSession? {
            SavedSession(refreshToken: "saved", person: ShellScreensTests.person, appleIdentifier: nil)
        }
        func erase() {}
    }
    nonisolated private static let person = UUID()

    nonisolated private static let clients = #"""
        [{"id":"cc000000-0000-4000-8000-000000000001","name":"River Lane Studio","email":"hello@example.com"},
         {"id":"cc000000-0000-4000-8000-000000000003","name":"Riverside Books","email":""}]
        """#
    nonisolated private static let invoices = #"""
        {"invoices":[{"id":"cd000000-0000-4000-8000-000000000001","root_id":"cd000000-0000-4000-8000-000000000001","number":"INV-0102",
                      "client_id":"cc000000-0000-4000-8000-000000000001","client_name":"River Lane Studio","issue_date":"2026-11-26","due_date":"2026-12-10",
                      "currency":"PHP","total":"9000.00","balance":"4500.00","state":"overdue","saved_at":"2026-11-26T08:00:00Z"}],"next":null}
        """#

    nonisolated private static func answer(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        let finds = seen.request.url?.query(percentEncoded: false)?.localizedCaseInsensitiveContains("river") == true
        if finds, seen.request.url?.path == "/rest/v1/workspace_clients" { return .init(body: clients) }
        if finds, seen.request.url?.path == "/api/v1/personal/invoices" { return .init(body: invoices) }
        return start(seen)
    }

    nonisolated private static func start(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        switch seen.request.url?.path ?? "" {
        case "/auth/v1/user": .init(body: "{\"id\":\"\(person)\",\"user_metadata\":{\"display_name\":\"Dirk\"}}")
        case "/api/v1/capabilities": .init(body: #"{"verified_identity":true,"premium_designs":true,"ai_assistant":true,"ai_designs_configured":true,"ai_backgrounds_configured":true,"complete_drafts_configured":true}"#)
        case "/rest/v1/business_profiles": .init(body: #"[{"profile":{"use":"business","name":"NasrinAI Software Development"}}]"#)
        case "/rest/v1/workspace_clients", "/rest/v1/invoice_drafts": .init(body: "[]")
        case "/api/v1/personal/invoices": .init(body: #"{"invoices":[],"next":null}"#)
        case "/api/v1/assistant/chat": .init(body: aries(seen))
        case "/api/v1/designs/generate": .init(body: designs)
        case "/api/v1/draft/invoice-totals": .init(body: totals)
        default: .init(status: 404, body: "{}")
        }
    }

    /// What Aries AI answers here. It looks at the last thing that was written.
    nonisolated private static func aries(_ seen: ServiceStub.Seen) -> String {
        let turns = seen.json?["messages"] as? [[String: Any]], words = turns?.last?["text"] as? String ?? ""
        if words.contains("refund") {
            return #"""
                {"source":"model","text":"Here are two ways to say it. Choose the one that fits how you work.","nothing_done":false,
                 "card":{"kind":"terms","options":[
                   {"title":"Refund before the work starts","text":"You can cancel before the work starts and get your payment back. Work that is already done is charged."},
                   {"title":"No refund of a deposit","text":"The deposit reserves your dates and isn’t refunded. Anything else you paid comes back within 14 days."}]}}
                """#
        }
        return #"""
            {"source":"model","text":"A small website usually has three parts to price:\n- Design and pages\n- Writing and pictures\n- Care after the launch\n\nI put the first part on an invoice.",
             "nothing_done":true,
             "card":{"kind":"draft","client":"Dirk","description":"Web design","quantity":"3","unit":"hours","unit_price":"1500.00"}}
            """#
    }
    nonisolated private static let totals = #"""
        {"currency":"PHP","kind":"provisional","subtotal":"4500.00","discount_total":"0.00","taxable_total":"4500.00","tax_total":"0.00","total":"4500.00",
         "lines":[{"gross":"4500.00","discount":"0.00","net":"4500.00","tax":"0.00","total":"4500.00"}]}
        """#
    nonisolated private static var designs: String {
        guard let all = try? PremiumCollection.bundled(),
              let made = try? JSONEncoder().encode(DesignSet(source: .openrouter, designs: Array(all.prefix(3)), note: "Made from your description")) else { return "{}" }
        return String(decoding: made, as: UTF8.self)
    }

    nonisolated private static let alerts = Data(#"""
        {"alerts":[{"estimate_id":"cd000000-0000-4000-8000-000000000001","kind":"overdue","client_id":"cc000000-0000-4000-8000-000000000001",
                    "client_name":"River Lane Studio","number":"INV-0102","currency":"PHP","balance":"4500.00","due_date":"2026-12-10"},
                   {"estimate_id":"cd000000-0000-4000-8000-000000000002","kind":"due_soon","client_id":"cc000000-0000-4000-8000-000000000002",
                    "client_name":"Maria Santos","number":"INV-0104","currency":"PHP","balance":"10000.00","due_date":"2026-12-28"}],"more":0}
        """#.utf8)

    /// A signed-in person with a plan. Nothing is saved outside this test.
    private func account(paid: Bool) async throws -> NativeAccount {
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: Self.person, email: "dirk@nasrinai.example", factors: nil))
        let account = NativeAccount(service: ServiceStub.service { Self.answer($0) }, vault: Pocket(), slots: AccountSlots(defaults: defaults),
                                    checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in paid }),
                                    owed: OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in throw CancellationError() }),
                                    notices: NoticeStore(defaults: defaults, fetch: { _ in Self.alerts }))
        await account.resume()
        await account.refreshNotices()
        account.setupOffered = true
        return account
    }

    private func picture(_ name: String, title: String? = nil, dark: Bool = false, on screen: SmallScreen? = nil,
                         until ready: () -> Bool = { true }, check: (UIWindow) -> Void = { _ in }, _ view: some View) async throws {
        let window = try show(view, on: screen)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { close(window) }
        try await Task.sleep(for: .seconds(1.5))
        // The simulator can hold the app for seconds while it looks for a keyboard.
        for _ in 0..<200 where !ready() { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertTrue(ready(), "\(name) never finished")
        try await Task.sleep(for: .milliseconds(300))
        if let title { XCTAssertTrue(shows(title, in: window), "\(name) is a picture of another page") }
        check(window)
        save(window, "shell-\(name)")
    }

    /// What a page does while it scrolls: its title takes the greeting's place in the bar.
    @MainActor @Observable fileprivate final class Scroll { var isSmall = false }

    /// A main page under the header, without the rest of the app.
    private struct Page: View {
        let account: NativeAccount
        let welcome: Welcome
        var logo = ""
        var scroll = Scroll()
        @State private var width: CGFloat = 390

        var body: some View {
            NavigationStack {
                MainPage("Home") { ErrorState(message: "Vayad couldn’t check. Check your connection.") {} }
                    .toolbar {
                        MainHeader(welcome: welcome, today: account.notices.today, news: account.notices.news,
                                   face: AccountFace(welcome: welcome, logo: logo, isSynced: account.premium),
                                   isPremium: account.premium, isSmall: scroll.isSmall, room: Welcome.room(onPage: width)) { _ in }
                    }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .environment(account)
        }
    }

    /// Whether words stand beside the fox. The bar can cut them away without a word to VoiceOver, so only the picture
    /// tells. It counts the points that stand out from the page, in the hundred points after the fox.
    private func greets(_ window: UIWindow) throws -> Bool {
        func bars(_ view: UIView) -> [UINavigationBar] { (view as? UINavigationBar).map { [$0] } ?? view.subviews.flatMap(bars) }
        let bar = try XCTUnwrap(bars(window).first)
        let frame = bar.convert(bar.bounds, to: window)
        let place = CGRect(x: 74, y: frame.midY - 20, width: 100, height: 40)
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        let whole = try XCTUnwrap(image.cgImage), width = Int(place.width), height = Int(place.height)
        let canvas = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
                                             space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue))
        // The canvas counts from below.
        canvas.draw(whole, in: CGRect(x: -place.minX, y: place.maxY - window.bounds.height, width: window.bounds.width, height: window.bounds.height))
        let bytes = try XCTUnwrap(canvas.data).bindMemory(to: UInt8.self, capacity: width * height)
        let points = UnsafeBufferPointer(start: bytes, count: width * height)
        let page = Int(try XCTUnwrap(points.first))
        return points.filter { abs(Int($0) - page) > 60 }.count > 40
    }

    /// The title takes the greeting's place while the page is scrolled, and the greeting comes back.
    func testTheGreetingStandsBesideTheFox() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        let morning = try XCTUnwrap(Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: Date()))
        let day = Welcome(now: morning), scroll = Scroll()
        let window = try show(Page(account: paid, welcome: day, scroll: scroll))
        defer { close(window) }
        try await Task.sleep(for: .seconds(1.5))
        XCTAssertTrue(try greets(window), "a stranger is not greeted")
        await day.meet(ServiceStub.service { Self.answer($0) }, try XCTUnwrap(paid.grant))
        try await Task.sleep(for: .seconds(1))
        XCTAssertTrue(try greets(window), "the greeting left when the name came")
        scroll.isSmall = true
        try await Task.sleep(for: .seconds(1))
        XCTAssertFalse(try greets(window), "the greeting stands in the title's way")
        scroll.isSmall = false
        try await Task.sleep(for: .seconds(1))
        XCTAssertTrue(try greets(window), "the greeting didn't come back")
    }

    func testTheHeader() async throws {
        let paid = try await account(paid: true), free = try await account(paid: false)
        defer { paid.logout(); free.logout() }
        let grant = try XCTUnwrap(paid.grant)
        let morning = try XCTUnwrap(Calendar.current.date(bySettingHour: 9, minute: 0, second: 0, of: Date()))
        let evening = try XCTUnwrap(Calendar.current.date(bySettingHour: 20, minute: 0, second: 0, of: Date()))
        let day = Welcome(now: morning), night = Welcome(now: evening)
        XCTAssertFalse(day.isNight)
        XCTAssertTrue(night.isNight)
        await day.meet(ServiceStub.service { Self.answer($0) }, grant)
        XCTAssertEqual(day.name, "Dirk")
        XCTAssertEqual(paid.notices.today, "1 overdue")
        try await picture("header", Page(account: paid, welcome: day))
        try await picture("header-night-dark", dark: true, Page(account: paid, welcome: night))
        try await picture("header-free", Page(account: free, welcome: Welcome(now: morning)))
        try await picture("header-large", Page(account: paid, welcome: day).environment(\.dynamicTypeSize, .accessibility3))
        let scroll = Scroll()
        scroll.isSmall = true
        try await picture("header-scrolled", Page(account: paid, welcome: day, scroll: scroll))
    }

    /// The whole app after signing in.
    private func app(_ account: NativeAccount) throws -> some View {
        RootView().environment(account).environment(try XCTUnwrap(account.draft)).environment(DeviceAppLock()).vayadLook()
    }

    func testTheSearch() async throws {
        let paid = try await account(paid: true)
        let draft = try XCTUnwrap(paid.draft)
        defer { paid.logout() }
        await draft.follow(premium: true, service: paid.service)
        XCTAssertTrue(draft.savesInAccount)
        func search(_ name: String, _ words: String, dark: Bool = false, on screen: SmallScreen? = nil, size: DynamicTypeSize = .large) async throws {
            let desk = SearchDesk()
            desk.words = words
            try await picture(name, dark: dark, on: screen, until: { if case .ready = desk.state { true } else { words.isEmpty } },
                              SearchSheet(desk: desk) { _ in }.environment(paid).environment(draft).environment(\.dynamicTypeSize, size))
        }
        try await search("search", "")
        try await search("search-found", "river")
        try await search("search-found-dark", "river", dark: true)
        try await search("search-none", "zebra")
        try await search("search-side", "river", on: .landscape)
        try await search("search-large", "river", size: .accessibility2)
    }

    private func settled(_ chats: ChatStore) async throws {
        for _ in 0..<300 where chats.work != nil { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertNil(chats.work)
    }

    /// Everything the chat can show, from the first question to a design. The words go to this file and nowhere else.
    func testAries() async throws {
        let paid = try await account(paid: true)
        let draft = try XCTUnwrap(paid.draft), chats = draft.chats
        defer { paid.logout() }
        await draft.follow(premium: true, service: paid.service)
        func chat() -> some View { ChatSheet { _ in }.environment(paid).environment(draft) }
        try await picture("chat-start", chat())
        try await picture("chat-start-side", on: .landscape, chat())

        chats.send("What should a small website cost?", with: draft.chatReach)
        XCTAssertTrue(chats.asksAboutAI(draft.chatReach), "Nothing is sent before the person allows it")
        try await picture("chat-asks", chat())
        try await picture("chat-asks-large", chat().environment(\.dynamicTypeSize, .accessibility2))
        chats.allowAI(with: draft.chatReach)
        try await settled(chats)
        XCTAssertNotNil(chats.current.messages.last?.card)
        try await picture("chat-answer", chat())
        try await picture("chat-answer-dark", dark: true, chat())
        try await picture("chat-answer-large", chat().environment(\.dynamicTypeSize, .accessibility2))

        chats.startNew()
        chats.send("How do I explain my refund rules?", with: draft.chatReach)
        try await settled(chats)
        try await picture("chat-terms", chat())

        chats.startNew(.design)
        try await picture("chat-looks", chat())
        chats.send("Sage green leaves with fine gold lines", with: draft.chatReach)
        XCTAssertTrue(chats.asksAboutDesigns, "The yes to answers doesn't cover a design")
        chats.allowDesigns(with: draft.chatReach)
        try await settled(chats)
        try await picture("chat-designs", chat())
        try await picture("chat-designs-dark", dark: true, chat())
        try await picture("chat-designs-huge", on: .narrow, chat().environment(\.dynamicTypeSize, .accessibility5))
        try await picture("chat-history", NavigationStack { ChatList(chats: chats, ask: { _ in }) {} })
    }

    /// The bell opens a page inside the page it was pressed on, so Back and the tabs are still there.
    func testTheNotifications() async throws {
        let work = try await WorkWorld(answers: ["/api/v1/capabilities": RoutineWorld.capabilities(followUps: true)])
        defer { work.close() }
        let account = work.account, notices = account.notices
        account.setupOffered = true
        await work.draft.follow(premium: true, service: account.service)
        notices.forget()
        AppRouter.shared.open(.notices)

        // One window for all three: an app that is closing can still take the request that is meant for the next one.
        let window = try show(app(account))
        /// Only the page itself marks things as seen, so this also says that the app went there.
        func isOpen() -> Bool { !notices.late.isEmpty && notices.messages.ready.count == 1 && notices.replies.count == 1 && notices.news == 0 }
        try await Task.sleep(for: .seconds(1.5))
        // A busy machine can need longer than the pause.
        for _ in 0..<100 where !isOpen() { try await Task.sleep(for: .milliseconds(200)) }
        XCTAssertTrue(isOpen(), "The page never had everything")
        XCTAssertNil(AppRouter.shared.pending)
        XCTAssertTrue(shows("Notifications", in: window), "This is a picture of another page")
        save(window, "shell-notices")
        window.overrideUserInterfaceStyle = .dark
        try await Task.sleep(for: .seconds(1))
        save(window, "shell-notices-dark")
        window.overrideUserInterfaceStyle = .light
        window.traitOverrides.preferredContentSizeCategory = .accessibilityLarge
        try await Task.sleep(for: .seconds(1))
        save(window, "shell-notices-large")

        // Keep the same window and navigation stack as the scene changes shape.
        let initial = window.frame
        for frame in [CGRect(origin: .zero, size: SmallScreen.narrow.size), initial] {
            window.frame = frame
            window.layoutIfNeeded()
            try await Task.sleep(for: .milliseconds(500))
            XCTAssertTrue(shows("Notifications", in: window))
            XCTAssertTrue(account.draft === work.draft)
            XCTAssertNil(AppRouter.shared.pending)
        }
        XCTAssertEqual(ServiceStub.requests.filter { $0.request.url?.path == "/rest/v1/rpc/release_notice" }.count, 1)
        close(window)

        try await picture("notices-settings", work.screen(NotificationSettings(notices: notices) {}))
        notices.change(.all, to: false)
        try await picture("notices-off", work.screen(NoticesView(notices: notices, retry: {}) { _ in }))

        let failing = NoticeStore(defaults: try XCTUnwrap(UserDefaults(suiteName: "vayad-pictures.none")), fetch: { _ in throw CancellationError() })
        await failing.load(try XCTUnwrap(account.grant), premium: true)
        try await picture("notices-failed", work.screen(NoticesView(notices: failing, retry: {}) { _ in }))
    }

    func testWeatherOnHome() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("weather-rain", check: { XCTAssertTrue(self.placesAreBelow($0)) },
                          app(paid).environment(\.weatherSky, .rain))
        try await picture("weather-snow-dark", dark: true, app(paid).environment(\.weatherSky, .snow))
        let suite = "vayad-weather." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: "vayad.reduceMotion")
        try await picture("weather-still", app(paid).environment(\.weatherSky, .storm).defaultAppStorage(defaults))
    }

    func testTheTabs() async throws {
        XCTAssertEqual(AppTab.allCases.map(\.icon), [.home, .invoices, .templates, .automation, .clients])
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("tabs", check: { XCTAssertTrue(self.placesAreBelow($0), "The five places aren’t all at the bottom") }, app(paid))
        try await picture("tabs-dark", dark: true, app(paid))
        let free = try await account(paid: false)
        defer { free.logout() }
        try await picture("tabs-free", app(free))
    }
}
#endif

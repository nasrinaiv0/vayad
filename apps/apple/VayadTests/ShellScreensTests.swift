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
        case "/api/v1/capabilities": .init(body: #"{"verified_identity":true,"premium_designs":true,"ai_assistant":true,"complete_drafts_configured":true}"#)
        case "/rest/v1/business_profiles": .init(body: #"[{"profile":{"use":"business","name":"NasrinAI Software Development"}}]"#)
        case "/rest/v1/workspace_clients", "/rest/v1/invoice_drafts": .init(body: "[]")
        default: .init(status: 404, body: "{}")
        }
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

    private func picture(_ name: String, dark: Bool = false, _ view: some View) async throws {
        let window = try show(view)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1.5))
        save(window, "shell-\(name)")
    }

    /// A main page under the header, without the rest of the app.
    private struct Page: View {
        let account: NativeAccount
        let welcome: Welcome
        var logo = ""
        var isSmall = false

        var body: some View {
            NavigationStack {
                MainPage("Home") { OwedSection(state: .failed("Vayad couldn’t check. Check your connection."), retry: {}) }
                    .toolbar {
                        MainHeader(welcome: welcome, today: account.notices.today, news: account.notices.news,
                                   face: AccountFace(welcome: welcome, logo: logo, isSynced: account.premium),
                                   isPremium: account.premium, isSmall: isSmall) { _ in }
                    }
            }
            .environment(account)
        }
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
        try await picture("header-scrolled", Page(account: paid, welcome: day, isSmall: true))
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
        func search(_ words: String = "") -> some View { SearchSheet(words: words) { _ in }.environment(paid).environment(draft) }
        try await picture("search", search())
        try await picture("search-found", search("river"))
        try await picture("search-found-dark", dark: true, search("river"))
        try await picture("search-none", search("zebra"))
        try await picture("search-large", search("river").environment(\.dynamicTypeSize, .accessibility2))
    }

    func testTheTabs() async throws {
        XCTAssertEqual(AppTab.allCases.map(\.icon), [.home, .invoices, .templates, .automation, .clients])
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("tabs", app(paid))
        try await picture("tabs-dark", dark: true, app(paid))
        let free = try await account(paid: false)
        defer { free.logout() }
        try await picture("tabs-free", app(free))
    }
}
#endif

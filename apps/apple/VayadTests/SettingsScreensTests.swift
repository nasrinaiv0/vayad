#if os(iOS)
import SwiftUI
import LocalAuthentication
import XCTest
@testable import Vayad

/// The pages of Settings with a made-up account. The answers come from this file, so nothing is requested.
@MainActor final class SettingsScreensTests: XCTestCase {
    /// Holds a sign-in for this test only.
    private final class Pocket: SessionVault, @unchecked Sendable {
        private var saved: SavedSession?
        init(_ person: UUID?) { saved = person.map { SavedSession(refreshToken: "saved", person: $0, appleIdentifier: nil) } }
        var holdsSession: Bool { saved != nil }
        func save(_ session: SavedSession) -> Bool { saved = session; return true }
        func open(_ context: LAContext?) async throws -> SavedSession? { saved }
        func erase() { saved = nil }
    }

    nonisolated private static let person = UUID(uuidString: "ca000000-0000-4000-8000-000000000001")!

    /// The sample business, already saved in the account.
    nonisolated private static let business = #"""
    [{"profile":{"use":"business","category":"technology","name":"NasrinAI Software Development","businessType":"Sole proprietorship",
      "email":"dirk@nasrinai.example","website":"https://nasrinai.example","tagline":"Software that earns trust",
      "policies":"Please pay by the due date. Contact us before then if something needs to change."}}]
    """#

    nonisolated private static func answer(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        switch seen.request.url?.path ?? "" {
        case "/auth/v1/user": .init(body: "{\"id\":\"\(person)\",\"user_metadata\":{\"display_name\":\"Dirk\"}}")
        case "/api/v1/settings/status": .init(body: #"{"capabilities":{"ai_assistant":true,"mailboxes_configured":true}}"#)
        case "/rest/v1/business_profiles": .init(body: business)
        case "/rest/v1/rpc/privacy_intake_available": .init(body: "true")
        default: .init(status: 404, body: "{}")
        }
    }

    /// Requests of five days ago, so the pictures never show a date that has passed.
    nonisolated private static func asked(_ rows: [(kind: String, status: String)]) -> String {
        let day = 86_400.0, sent = Date(timeIntervalSinceNow: -5 * day), due = Date(timeIntervalSinceNow: 25 * day)
        let written = sent.formatted(.iso8601), promised = due.formatted(.iso8601.year().month().day())
        return "[" + rows.map {
            "{\"id\":\"\(UUID())\",\"kind\":\"\($0.kind)\",\"status\":\"\($0.status)\",\"created_at\":\"\(written)\",\"due_on\":\"\(promised)\",\"on_hold\":false}"
        }.joined(separator: ",") + "]"
    }

    /// A signed-in person with a plan, or the same person restricted to recovery. No live requests.
    private func account(paid: Bool, asked: [(kind: String, status: String)] = [],
                         deletion: DeletionFixture = .active) async throws -> NativeAccount {
        let requests = Self.asked(asked)
        let status = deletion.answer()
        let locked = deletion != .active
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: Self.person, email: "dirk@nasrinai.example", factors: nil, usesApple: locked))
        let account = NativeAccount(service: ServiceStub.service { seen in
            switch seen.request.url?.path {
            case "/api/v1/capabilities" where locked: .init(status: 423)
            case "/rest/v1/rpc/account_deletion_status": status
            case "/rest/v1/rpc/schedule_account_deletion": DeletionFixture.verify.answer()
            case "/rest/v1/rpc/read_privacy_requests": .init(body: requests)
            case "/auth/v1/logout": .init(status: 204)
            default: Self.answer(seen)
            }
        }, vault: Pocket(Self.person), slots: AccountSlots(defaults: defaults),
                                    checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { service, current in
                                        if locked { return try await service.subscribed(current) }
                                        return paid
                                    }),
                                    owed: OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in throw CancellationError() }))
        await account.resume()
        return account
    }

    private func picture(_ name: String, dark: Bool = false, on screen: SmallScreen? = nil, _ view: some View) async throws {
        let window = try show(view, on: screen)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { close(window) }
        try await Task.sleep(for: .seconds(1.2))
        save(window, "settings-\(name)")
    }

    private func shown(_ page: some View, _ account: NativeAccount) -> some View {
        NavigationStack { page }.environment(account).environment(DeviceAppLock())
    }

    func testTheIndexAndTheAccount() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("index", shown(SettingsView(), paid))
        try await picture("index-dark", dark: true, shown(SettingsView(), paid))
        try await picture("index-large", shown(SettingsView(), paid).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("account", AccountSheet().environment(paid).environment(DeviceAppLock()))
        try await picture("account-dark", dark: true, AccountSheet().environment(paid).environment(DeviceAppLock()))
        try await picture("profile", shown(ProfileSettings(), paid))
    }

    func testAddingAnAccount() async throws {
        let free = try await account(paid: false)
        defer { free.logout() }
        let original = try XCTUnwrap(free.grant?.login)
        let candidate = try XCTUnwrap(free.addingAccount())
        defer { candidate.endSignIn() }
        let lock = DeviceAppLock()
        // Present the actual half-height sheet so a button pushed below the fold is visible in review.
        let accountPage = Look.canvas.sheet(isPresented: .constant(true)) { AccountSheet() }
            .environment(free).environment(lock)
        try await picture("account-free", accountPage)
        let next = AddAccountSheet(candidate: candidate, back: {}, finished: {})
            .environment(free).environment(lock).environment(\.scenePhase, .active)
        try await picture("add-account", next)
        try await picture("add-account-dark", dark: true, next)
        try await picture("add-account-large", on: .narrow, next.dynamicTypeSize(.accessibility2))
        XCTAssertEqual(free.grant?.login, original)
        XCTAssertNil(candidate.draft)
        XCTAssertNil(candidate.proposal)
    }

    func testThePagesOfSettings() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("appearance", shown(AppearanceSettings(), paid))
        try await picture("appearance-small", on: .narrow, shown(AppearanceSettings(), paid).dynamicTypeSize(.xxxLarge))
        try await picture("appearance-dark", dark: true, shown(AppearanceSettings(), paid))
        try await picture("defaults", shown(InvoiceDefaultsSettings(), paid))
        try await picture("automation", shown(AutomationSettings(), paid))
        try await picture("region", shown(RegionSettings(), paid))
        try await picture("lock", shown(AppLockSettings(), paid))
        try await picture("two-factor", shown(TwoFactorSettings(), paid))
        try await picture("devices", shown(DevicesSettings(), paid))
        try await picture("privacy", shown(PrivacySettings(), paid))
        try await picture("data", shown(DataSettings(), paid))
        try await picture("support", shown(SupportSettings(service: Self.status), paid))
        try await picture("support-dark", dark: true, shown(SupportSettings(service: Self.status), paid))
        try await picture("plans", shown(PlanView(), paid))
        try await picture("plans-dark", dark: true, shown(PlanView(), paid))
        try await picture("plans-large", shown(PlanView(), paid).environment(\.dynamicTypeSize, .accessibility2))
    }

    func testTheStoreOptions() async throws {
        let free = try await account(paid: false)
        defer { free.logout() }
        let checkout = AppleCheckout()
        let store = TestShop()
        store.production()
        await checkout.load(store)
        let panel = shown(SettingsForm { AppleStorePlans(checkout: checkout) }, free)
        try await picture("store-prices", panel)
        try await picture("store-large", dark: true, on: .narrow, panel.environment(\.dynamicTypeSize, .accessibility2))
        store.purchasable = false
        await checkout.load(store)
        try await picture("store-restore", panel)
        await checkout.load(TestShop())
        try await picture("store-test", dark: true, panel)
        XCTAssertEqual(store.attempts, 0)
        XCTAssertEqual(store.syncs, 0)
    }

    func testTheBusinessAndItsTerms() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("business", shown(BusinessSettings(), paid))
        try await picture("business-dark", dark: true, shown(BusinessSettings(), paid))
        try await picture("business-large", shown(BusinessSettings(), paid).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("wording", shown(WordingSettings(), paid))
        try await picture("terms", TermsSheet(text: "Thank you for your business.", business: .technology) { _ in }.environment(paid))
        try await picture("terms-dark", dark: true, TermsSheet(text: "", business: .technology) { _ in }.environment(paid))
        try await picture("consent", ScrollView { AiConsentQuestion {} later: {}.padding(20) }.background(Look.canvas))
        try await picture("country", shown(CountryPage(country: .constant("PH")), paid))
    }

    func testSetupOfABusinessAndOfOnePerson() async throws {
        let paid = try await account(paid: true), draft = try XCTUnwrap(paid.draft)
        defer { paid.logout() }
        try await picture("setup-business", SetupView {}.environment(paid).environment(draft))
        try await picture("setup-business-dark", dark: true, SetupView {}.environment(paid).environment(draft))
    }

    func testSetupOnThisDevice() async throws {
        let free = try await account(paid: false), draft = try XCTUnwrap(free.draft)
        defer { free.logout() }
        try await picture("setup", SetupView {}.environment(free).environment(draft))
        try await picture("setup-large", SetupView {}.environment(free).environment(draft).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("setup-side", on: .landscape, SetupView {}.environment(free).environment(draft))
    }

    func testSigningIn() async throws {
        // The film would cover the page.
        let film = UserDefaults.standard.object(forKey: IntroFilm.seenKey)
        UserDefaults.standard.set(true, forKey: IntroFilm.seenKey)
        defer { UserDefaults.standard.set(film, forKey: IntroFilm.seenKey) }
        let nobody = NativeAccount(service: ServiceStub.service { Self.answer($0) }, vault: Pocket(nil))
        try await picture("front", shown(WelcomeView(), nobody))
        try await picture("front-dark", dark: true, shown(WelcomeView(), nobody))
        try await picture("signin", shown(SignInView(), nobody))
        try await picture("signin-dark", dark: true, shown(SignInView(), nobody))
        try await picture("signin-large", shown(SignInView(), nobody).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("code", shown(ScrollView { SignInCode(email: "dirk@nasrinai.example").padding(24) }.background(Look.canvas), nobody))
        try await picture("code-dark", dark: true, shown(ScrollView {
            SignInCode(email: "studio@example.test").padding(24)
        }.background(Look.canvas), nobody))
        try await picture("code-large", on: .narrow, shown(ScrollView {
            SignInCode(email: "studio@example.test").padding(20)
        }.background(Look.canvas), nobody).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("code-factor", shown(ScrollView { SignInCode(email: nil).padding(24) }.background(Look.canvas), nobody))
    }

    func testTheLockAndTheWidgets() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: "vayad.deviceAppLock")
        let lock = DeviceAppLock(defaults: defaults)
        XCTAssertTrue(lock.locked)
        try await picture("locked", LockPage().environment(lock))
        try await picture("locked-dark", dark: true, LockPage().environment(lock))
        try await picture("locked-large", LockPage().environment(lock).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("cover", LockCover())
        try await picture("widgets", shown(WidgetSettingsView(owed: paid.owed, premium: true), paid))
        try await picture("widgets-dark", dark: true, shown(WidgetSettingsView(owed: paid.owed, premium: false), paid))
    }

    func testTheLockKeepsWhatWasOpen() async throws {
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: "vayad.deviceAppLock")
        let lock = DeviceAppLock(defaults: defaults, startsLocked: false)
        var isGone = false
        let window = try show(ProtectedAppScene { Text(verbatim: "Half a form").onDisappear { isGone = true } }
            .environment(lock).environment(\.scenePhase, .active))
        defer { close(window) }
        try await Task.sleep(for: .seconds(0.5))
        lock.protectInBackground()
        try await Task.sleep(for: .seconds(0.5))
        let front = try XCTUnwrap(window.windowScene?.keyWindow)
        defer { front.isHidden = true }
        XCTAssertTrue(lock.locked)
        XCTAssertFalse(isGone, "It waits under the lock")
        XCTAssertFalse(front === window)
        XCTAssertGreaterThan(front.windowLevel.rawValue, UIWindow.Level.alert.rawValue, "Also above a question that was open")
        XCTAssertTrue(window.accessibilityElementsHidden, "VoiceOver finds only the lock")
    }

    func testHelpAndPolicies() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("help", shown(HelpCenter().sheetTitle(Text("Help Center")), paid))
        try await picture("help-dark", dark: true, shown(HelpCenter().sheetTitle(Text("Help Center")), paid))
        try await picture("help-large", shown(HelpCenter().sheetTitle(Text("Help Center")), paid).environment(\.dynamicTypeSize, .accessibility2))
        try await picture("policy", shown(PolicyDraftView(document: .privacy), paid))
        try await picture("policy-dark", dark: true, shown(PolicyDraftView(document: .terms), paid))
        try await picture("policy-large", shown(PolicyDraftView(document: .deletion), paid).environment(\.dynamicTypeSize, .accessibility2))
    }

    func testRequestsAboutTheOwnData() async throws {
        let person = try await account(paid: true, asked: [("erasure", "in_review"), ("account_deletion", "received"), ("access", "completed")])
        defer { person.logout() }
        let grant = try XCTUnwrap(person.grant)
        try await picture("requests", shown(PrivacySettings(), person))
        try await picture("deletion-asked", shown(PrivacyCenter(grant: grant), person).environment(\.scenePhase, .active))
        XCTAssertTrue(ServiceStub.requests.contains { $0.request.url?.path == "/rest/v1/rpc/account_deletion_status" })
    }

    func testAskingForDeletion() async throws {
        let person = try await account(paid: false)
        defer { person.logout() }
        let grant = try XCTUnwrap(person.grant)
        let page = shown(PrivacyCenter(grant: grant), person).environment(\.scenePhase, .active)
        try await picture("deletion", page)
        try await picture("deletion-dark", dark: true, page)
        try await picture("deletion-large", page.environment(\.dynamicTypeSize, .accessibility2))
        XCTAssertTrue(ServiceStub.requests.contains { $0.request.url?.path == "/rest/v1/rpc/read_privacy_requests" })
    }

    /// The real welcome gate must offer only recovery after a workspace lock, even for a previously paid account.
    private func restricted(_ fixture: DeletionFixture) async throws -> NativeAccount {
        let person = try await account(paid: true, deletion: fixture)
        let grant = try XCTUnwrap(person.deletionGrant)
        XCTAssertTrue(grant.user.usesApple)
        XCTAssertNil(person.grant)
        XCTAssertNil(person.draft)
        XCTAssertFalse(person.premium)
        return person
    }

    private func checkRecoveryRequests() {
        // Logging out an earlier test account can finish while the next page opens.
        let paths = ServiceStub.requests.compactMap { $0.request.url?.path }.filter { $0 != "/auth/v1/logout" }
        XCTAssertEqual(Set(paths), ["/api/v1/capabilities", "/rest/v1/rpc/account_deletion_status"])
    }

    private func recoveryPage(_ person: NativeAccount) -> some View {
        WelcomeView().environment(person).environment(\.scenePhase, .active)
    }

    func testScheduledDeletion() async throws {
        let person = try await restricted(.pending)
        defer { person.endSignIn() }
        let page = recoveryPage(person)
        try await picture("recovery", page)
        try await picture("recovery-dark", dark: true, page)
        try await picture("recovery-large", page.environment(\.dynamicTypeSize, .accessibility2))
        try await picture("recovery-small", on: .narrow, page)
        checkRecoveryRequests()
    }

    func testOtherRecoveryStates() async throws {
        let older = try await restricted(.verify)
        try await picture("recovery-verify", recoveryPage(older))
        checkRecoveryRequests()
        older.endSignIn()

        let past = try await restricted(.processing)
        try await picture("recovery-processing", recoveryPage(past))
        checkRecoveryRequests()
        past.endSignIn()

        let offline = try await restricted(.offline)
        try await picture("recovery-offline", recoveryPage(offline))
        checkRecoveryRequests()
        XCTAssertNotNil(offline.deletionGrant)
        XCTAssertNil(offline.grant)
        offline.endSignIn()
    }

    func testAfterSchedulingDeletion() async throws {
        let person = try await account(paid: false)
        let grant = try XCTUnwrap(person.grant)
        let desk = DeletionDesk()
        await desk.load(person, grant)
        await desk.schedule(person, grant)
        XCTAssertNil(person.grant)
        XCTAssertNil(person.deletionGrant)
        XCTAssertNotNil(person.deletionNotice)
        try await picture("recovery-scheduled", recoveryPage(person))
    }

    func testABusinessOnThisDeviceOnly() async throws {
        let free = try await account(paid: false)
        defer { free.logout() }
        try await picture("business-free", shown(BusinessSettings(), free))
    }

    func testTheColoursOfALogoAreRead() throws {
        let picture = UIGraphicsImageRenderer(size: CGSize(width: 64, height: 64)).pngData { context in
            UIColor(red: 200 / 255, green: 20 / 255, blue: 30 / 255, alpha: 1).setFill()
            context.fill(CGRect(x: 0, y: 0, width: 64, height: 32))
        }
        let colours = try XCTUnwrap(InvoiceLogo(picture)).brandColours
        XCTAssertEqual(colours.count, 1, "The clear half is not a color")
        let red = try XCTUnwrap(colours.first.map(HexColour.channels))
        for (found, drawn) in zip(red, [200.0, 20, 30]) { XCTAssertEqual(found, drawn, accuracy: 6) }
    }

    /// The public service, answered by this file.
    private static let status: APIClient = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ServiceStub.self]
        return APIClient(baseURL: URL(string: "https://vayad.nasrinai.com")!, session: URLSession(configuration: configuration))
    }()
}
#endif

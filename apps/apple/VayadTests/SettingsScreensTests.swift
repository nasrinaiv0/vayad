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
        init(_ person: UUID) { saved = SavedSession(refreshToken: "saved", person: person, appleIdentifier: nil) }
        var holdsSession: Bool { saved != nil }
        func save(_ session: SavedSession) -> Bool { saved = session; return true }
        func open(_ context: LAContext?) async throws -> SavedSession? { saved }
        func erase() { saved = nil }
    }

    nonisolated private static let person = UUID(uuidString: "ca000000-0000-4000-8000-000000000001")!

    nonisolated private static func answer(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        switch seen.request.url?.path ?? "" {
        case "/auth/v1/user": .init(body: "{\"id\":\"\(person)\",\"user_metadata\":{\"display_name\":\"Dirk\"}}")
        case "/api/v1/settings/status": .init(body: #"{"capabilities":{"ai_assistant":true,"mailboxes_configured":true}}"#)
        default: .init(status: 404, body: "{}")
        }
    }

    /// A signed-in person with a plan. Nothing is saved outside this test.
    private func account(paid: Bool) async throws -> NativeAccount {
        let suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: Self.person, email: "dirk@nasrinai.example", factors: nil))
        let account = NativeAccount(service: ServiceStub.service { Self.answer($0) }, vault: Pocket(Self.person), slots: AccountSlots(defaults: defaults),
                                    checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in paid }),
                                    owed: OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in throw CancellationError() }))
        await account.resume()
        return account
    }

    private func picture(_ name: String, dark: Bool = false, _ view: some View) async throws {
        let window = try show(view)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { window.isHidden = true }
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

    func testThePagesOfSettings() async throws {
        let paid = try await account(paid: true)
        defer { paid.logout() }
        try await picture("appearance", shown(AppearanceSettings(), paid))
        try await picture("appearance-dark", dark: true, shown(AppearanceSettings(), paid))
        try await picture("defaults", shown(InvoiceDefaultsSettings(), paid))
        try await picture("region", shown(RegionSettings(), paid))
        try await picture("lock", shown(AppLockSettings(), paid))
        try await picture("devices", shown(DevicesSettings(), paid))
        try await picture("privacy", shown(PrivacySettings(), paid))
        try await picture("data", shown(DataSettings(), paid))
        try await picture("support", shown(SupportSettings(service: Self.status), paid))
        try await picture("support-dark", dark: true, shown(SupportSettings(service: Self.status), paid))
        try await picture("plans", shown(PlanView(), paid))
        try await picture("plans-dark", dark: true, shown(PlanView(), paid))
        try await picture("plans-large", shown(PlanView(), paid).environment(\.dynamicTypeSize, .accessibility2))
    }

    /// The public service, answered by this file.
    private static let status: APIClient = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ServiceStub.self]
        return APIClient(baseURL: URL(string: "https://vayad.nasrinai.com")!, session: URLSession(configuration: configuration))
    }()
}
#endif

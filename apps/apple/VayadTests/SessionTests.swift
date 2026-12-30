import LocalAuthentication
import XCTest
@testable import Vayad

/// Stands in for the Keychain. The simulator build is unsigned and has no Keychain access.
private final class MemoryVault: SessionVault, @unchecked Sendable {
    var saved: SavedSession?
    var refusesToSave = false
    var cancelled = false
    var holdsSession: Bool { saved != nil }
    func save(_ session: SavedSession) -> Bool {
        saved = refusesToSave ? nil : session
        return !refusesToSave
    }
    func open(_ context: LAContext?) async throws -> SavedSession? {
        if cancelled { throw LAError(.userCancel) }
        return saved
    }
    func erase() { saved = nil }
}

@MainActor final class SessionTests: XCTestCase {
    private let person = UUID()
    private let suite = "vayad-tests." + UUID().uuidString
    private let vault = MemoryVault()

    override func tearDown() async throws { UserDefaults().removePersistentDomain(forName: suite) }

    private func grant(_ token: String, for id: UUID? = nil, lasts: TimeInterval = 600, refresh: String? = "next",
                       factors: [AccountService.Factor]? = nil) -> AccountService.Grant {
        .init(access_token: token, expiresAt: Date().addingTimeInterval(lasts),
              user: .init(id: id ?? person, email: nil, factors: factors), refresh_token: refresh)
    }

    private func account(service: AccountService = AccountService(), weather: LocalWeather? = nil,
                         renew: @escaping @Sendable (String) async throws -> AccountService.Grant,
                         paid: @escaping @Sendable () async throws -> Bool = { true }) throws -> NativeAccount {
        let slots = AccountSlots(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)))
        return NativeAccount(service: service, vault: vault, slots: slots, checks: .init(
            renew: { _, token in try await renew(token) }, validate: { _, grant in grant }, subscribed: { _, _ in try await paid() }), weather: weather)
    }

    private func keep(_ token: String = "saved") { vault.saved = SavedSession(refreshToken: token, person: person, appleIdentifier: "apple-id") }

    func testOpeningAsksTheVaultAndSavesTheReplacementFirst() async throws {
        keep()
        let fresh = grant("fresh", refresh: "second")
        let saved = vault
        let account = try account(renew: { token in
            XCTAssertEqual(token, "saved")
            return fresh
        }, paid: {
            XCTAssertEqual(saved.saved?.refreshToken, "second", "A later failure must not lose the replacement")
            return true
        })
        XCTAssertTrue(account.awaitsUnlock)
        XCTAssertNil(account.grant)
        await account.resume()
        XCTAssertEqual(account.grant?.access_token, "fresh")
        XCTAssertNotNil(account.draft)
        XCTAssertFalse(account.awaitsUnlock)
        XCTAssertEqual(account.appleCredential?.identifier, "apple-id")
        account.logout()
        XCTAssertFalse(vault.holdsSession)
        XCTAssertFalse(account.awaitsUnlock)
    }

    func testCancellingOrLosingTheConnectionKeepsTheSavedSignIn() async throws {
        keep()
        let fresh = grant("fresh", refresh: "second")
        let account = try account(renew: { _ in throw URLError(.notConnectedToInternet) })
        vault.cancelled = true
        await account.resume()
        XCTAssertTrue(account.awaitsUnlock)
        XCTAssertFalse(account.busy)
        vault.cancelled = false
        await account.resume()
        XCTAssertTrue(account.awaitsUnlock)
        XCTAssertFalse(account.message.isEmpty)
        XCTAssertEqual(vault.saved?.refreshToken, "saved")

        // The renewal worked and the plan check did not: the replacement is what stays.
        let offline = try self.account(renew: { _ in fresh }, paid: { throw URLError(.timedOut) })
        await offline.resume()
        XCTAssertNil(offline.grant)
        XCTAssertTrue(offline.awaitsUnlock)
        XCTAssertEqual(vault.saved?.refreshToken, "second")
    }

    func testARefusedOrSwappedSignInIsForgotten() async throws {
        for status in [400, 401, 403] {
            keep()
            try DraftDisk.standard.write(DeviceDraft(form: written), owner: person)
            let account = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(status) })
            await account.resume()
            XCTAssertFalse(vault.holdsSession)
            XCTAssertFalse(account.awaitsUnlock)
            XCTAssertEqual(account.message, "Your sign-in ended. Sign in again to go on with your invoice.")
            XCTAssertNil(account.grant)
            XCTAssertNil(account.draft, "Nothing opens before the same person has signed in")
            await signIn(account, as: person)
            XCTAssertEqual(account.draft?.clientName, "River Lane")
            account.logout()
            XCTAssertNil(DraftDisk.standard.read(person), "Logging out takes it along")
        }
        keep()
        let other = grant("other", for: UUID())
        let account = try account(renew: { _ in other })
        await account.resume()
        XCTAssertNil(account.grant)
        XCTAssertFalse(vault.holdsSession)
        XCTAssertEqual(account.message, "Your sign-in ended. Sign in again to go on.")
    }

    // MARK: A sign-in that ends by itself takes nothing

    private var written: DraftForm {
        var form = DraftForm(currency: "PHP", days: 30)
        form.client = "River Lane"
        return form
    }

    /// Signs someone in with a code by email. The address starts with the account's number.
    @Sendable nonisolated private static func provider(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        switch seen.request.url?.path {
        case "/auth/v1/verify":
            let id = (seen.json?["email"] as? String ?? "").prefix { $0 != "@" }
            return .init(body: "{\"access_token\":\"\(id)\",\"expires_in\":600,\"user\":{\"id\":\"\(id)\"}}")
        case "/auth/v1/user": return .init(body: "{\"id\":\"\(seen.token?.dropFirst(7) ?? "")\"}")
        default: return .init(status: 401)
        }
    }
    private func signIn(_ account: NativeAccount, as id: UUID) async {
        await account.authenticate("/auth/v1/verify", body: ["email": "\(id)@example.test", "token": "123456", "type": "email"])
    }

    /// The device can't keep the sign-in, so a refusal ends it. Only the same person gets the invoice back.
    func testARefusalKeepsTheInvoiceForTheSamePersonOnly() async throws {
        vault.refusesToSave = true
        let account = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) })
        await signIn(account, as: person)
        account.draft?.clientName = "River Lane"
        account.contacts = [LocalContact(name: "Haven Coffee")]
        let permit = try XCTUnwrap(account.draft?.exportPermit)
        await account.grant?.checkResponse(401)
        XCTAssertNil(account.grant)
        XCTAssertFalse(permit.isValid)
        XCTAssertEqual(account.message, "Your sign-in has to be renewed. Sign in again to go on. What you were working on waits on this device.")
        await signIn(account, as: person)
        XCTAssertEqual(account.draft?.clientName, "River Lane")
        XCTAssertEqual(account.contacts.map(\.name), ["Haven Coffee"])

        await account.grant?.checkResponse(401)
        let other = UUID()
        await signIn(account, as: other)
        XCTAssertNil(account.grant, "A spare Premium spot can't replace a locked invoice")
        XCTAssertEqual(account.draft?.owner, person)
        XCTAssertEqual(DraftDisk.standard.read(person)?.form?.client, "River Lane")
        await signIn(account, as: person)
        XCTAssertEqual(account.contacts.map(\.name), ["Haven Coffee"])
        account.useAnotherAccount()
        await signIn(account, as: other)
        XCTAssertEqual(account.draft?.owner, other)
        XCTAssertEqual(account.draft?.clientName, "")
        XCTAssertTrue(account.contacts.isEmpty)
        XCTAssertNil(DraftDisk.standard.read(person))
        account.logout()
    }

    func testTheEndOfTheHourKeepsTheInvoiceWithoutASavedSignIn() async throws {
        keep()
        vault.refusesToSave = true
        let short = grant("short", lasts: 0.5)
        let account = try account(renew: { _ in short })
        await account.resume()
        account.draft?.clientName = "River Lane"
        try await Task.sleep(for: .seconds(0.7))
        account.expireIfNeeded()
        XCTAssertNil(account.grant)
        XCTAssertFalse(account.awaitsUnlock)
        XCTAssertEqual(account.message, "Your sign-in ended. Sign in again to go on with your invoice.")
        XCTAssertEqual(account.draft?.clientName, "River Lane")
        account.logout()
    }

    /// Going back from the sign-in page, or to another way to sign in, is not logging out.
    func testLeavingTheSignInPageTakesNothing() async throws {
        keep()
        try DraftDisk.standard.write(DeviceDraft(form: written), owner: person)
        let account = try account(renew: { _ in throw URLError(.timedOut) })
        await account.resume()
        account.endSignIn()
        XCTAssertFalse(vault.holdsSession)
        XCTAssertFalse(account.awaitsUnlock)
        XCTAssertTrue(account.message.isEmpty)
        XCTAssertEqual(DraftDisk.standard.read(person)?.form?.client, "River Lane")
        account.signOut()
        XCTAssertNil(DraftDisk.standard.read(person))
    }

    func testFreeLogoutReleasesItsSpotBeforeADifferentVerifiedLogin() async throws {
        let service = ServiceStub.service(Self.provider)
        let first = try account(service: service, renew: { _ in throw APIError.server(400) }, paid: { false })
        await signIn(first, as: person)
        XCTAssertEqual(first.grant?.user.id, person)
        first.draft?.clientName = "Private"
        first.contacts = [LocalContact(name: "Private")]
        first.logout()
        XCTAssertFalse(vault.holdsSession)
        XCTAssertNil(first.grant)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        XCTAssertNil(defaults.object(forKey: "vayad.accountSlots.v1"))
        let next = try account(service: service, renew: { _ in throw APIError.server(400) }, paid: { false })
        let other = UUID()
        await signIn(next, as: other)
        XCTAssertEqual(next.grant?.user.id, other)
        XCTAssertEqual(next.draft?.owner, other)
        XCTAssertEqual(next.draft?.clientName, "")
        XCTAssertTrue(next.contacts.isEmpty)
        next.useAnotherAccount()
        XCTAssertTrue(next.switchingAccount)
        XCTAssertNil(next.grant)
        await signIn(next, as: person)
        XCTAssertFalse(next.switchingAccount)
        XCTAssertEqual(next.grant?.user.id, person)
        XCTAssertEqual(next.draft?.clientName, "")
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
        next.logout()
    }

    @Sendable nonisolated private static func withRefresh(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        guard seen.request.url?.path == "/auth/v1/verify" else { return provider(seen) }
        let id = (seen.json?["email"] as? String ?? "").prefix { $0 != "@" }
        return .init(body: "{\"access_token\":\"\(id)\",\"refresh_token\":\"new-\(id)\",\"expires_in\":600,\"user\":{\"id\":\"\(id)\"}}")
    }

    func testBackFromAddingAnAccountRetainsLoginInvoiceAndVault() async throws {
        let app = try account(service: ServiceStub.service(Self.withRefresh), renew: { _ in throw APIError.server(400) }, paid: { false })
        await signIn(app, as: person)
        app.draft?.clientName = "Private"
        app.contacts = [LocalContact(name: "Private")]
        let original = try XCTUnwrap(app.grant?.login)
        let second = try XCTUnwrap(app.addingAccount())
        let target = UUID()
        await signIn(second, as: target)
        XCTAssertNil(second.grant)
        XCTAssertNil(second.draft)
        XCTAssertEqual(second.proposal?.user.id, target)
        XCTAssertEqual(app.grant?.login, original)
        second.endSignIn()
        XCTAssertFalse(app.acceptAccount(second))
        XCTAssertEqual(app.grant?.login, original)
        XCTAssertEqual(app.draft?.clientName, "Private")
        XCTAssertEqual(app.contacts.first?.name, "Private")
        XCTAssertEqual(vault.saved?.person, person)
        let same = try XCTUnwrap(app.addingAccount())
        await signIn(same, as: person)
        XCTAssertNil(same.proposal)
        XCTAssertFalse(app.acceptAccount(same))
        XCTAssertEqual(app.draft?.clientName, "Private")
        app.logout()
    }

    func testBackRevokesALateSignInWithoutTouchingTheOpenAccount() async throws {
        let target = UUID()
        let release = DispatchSemaphore(value: 0)
        let service = ServiceStub.service { seen in
            if seen.request.url?.path == "/auth/v1/verify",
               seen.json?["email"] as? String == "\(target)@example.test" {
                guard release.wait(timeout: .now() + 5) == .success else { return .init(status: 503) }
            }
            return Self.withRefresh(seen)
        }
        let app = try account(service: service, renew: { _ in throw APIError.server(400) }, paid: { false })
        await signIn(app, as: person)
        defer { app.logout() }
        app.draft?.clientName = "Private"
        let original = try XCTUnwrap(app.grant?.login)
        let second = try XCTUnwrap(app.addingAccount())
        let pending = Task { await signIn(second, as: target) }
        func requested() -> Bool {
            ServiceStub.requests.contains { $0.json?["email"] as? String == "\(target)@example.test" }
        }
        for _ in 0..<100 where !requested() { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(requested())
        second.endSignIn()
        release.signal()
        await pending.value
        let revoked = ServiceStub.requests.filter { $0.request.url?.path == "/auth/v1/logout" }
        XCTAssertEqual(revoked.compactMap(\.token), ["Bearer \(target)"])
        XCTAssertEqual(revoked.first?.request.url?.query, "scope=local")
        XCTAssertNil(second.proposal)
        XCTAssertEqual(app.grant?.login, original)
        XCTAssertEqual(vault.saved?.person, person)
        XCTAssertEqual(app.draft?.clientName, "Private")
    }

    func testOnlyAConfirmedAdditionReplacesTheFreeDeviceAccount() async throws {
        let app = try account(service: ServiceStub.service(Self.withRefresh), renew: { _ in throw APIError.server(400) }, paid: { false })
        await signIn(app, as: person)
        app.draft?.clientName = "Private"
        let second = try XCTUnwrap(app.addingAccount())
        let target = UUID()
        await signIn(second, as: target)
        XCTAssertTrue(app.acceptAccount(second))
        XCTAssertNil(second.proposal)
        second.endSignIn()
        XCTAssertEqual(app.grant?.user.id, target)
        XCTAssertEqual(app.draft?.owner, target)
        XCTAssertEqual(app.draft?.clientName, "")
        XCTAssertEqual(vault.saved?.person, target)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
        XCTAssertTrue(AccountSlots(defaults: defaults).isActive(target))
        app.logout()
    }

    func testFourthAndStaleAdditionsCannotEvictTheCurrentAccount() async throws {
        let app = try account(service: ServiceStub.service(Self.withRefresh), renew: { _ in throw APIError.server(400) })
        await signIn(app, as: person)
        let stale = try XCTUnwrap(app.addingAccount())
        await signIn(stale, as: UUID())
        let third = UUID()
        for target in [UUID(), third] {
            let next = try XCTUnwrap(app.addingAccount())
            await signIn(next, as: target)
            XCTAssertTrue(app.acceptAccount(next))
        }
        app.draft?.clientName = "Private"
        XCTAssertFalse(app.acceptAccount(stale))
        let full = try XCTUnwrap(app.addingAccount())
        await signIn(full, as: UUID())
        XCTAssertNil(full.proposal)
        XCTAssertTrue(full.message.contains("three accounts"))
        XCTAssertFalse(app.acceptAccount(full))
        XCTAssertEqual(app.grant?.user.id, third)
        XCTAssertEqual(app.draft?.clientName, "Private")
        let again = try XCTUnwrap(app.addingAccount())
        await signIn(again, as: person)
        XCTAssertTrue(app.acceptAccount(again))
        XCTAssertEqual(app.grant?.user.id, person)
        app.logout()
    }

    func testFreeLoginAfterOlderCleanLogoutRepairsAnOrphanedReservation() async throws {
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: { false })
        app.logout()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defaults.set([String(repeating: "a", count: 64)], forKey: "vayad.accountSlots.v1")
        await signIn(app, as: person)
        XCTAssertEqual(app.grant?.user.id, person)
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
        app.logout()
    }

    func testPaidSwitchRetainsThreeSpotsAndLogoutReleasesOne() async throws {
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) })
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let people = [person, UUID(), UUID()]
        for id in people {
            await signIn(app, as: id)
            XCTAssertEqual(app.grant?.user.id, id)
            app.useAnotherAccount()
            XCTAssertTrue(app.switchingAccount)
            XCTAssertNil(app.grant)
            XCTAssertNil(app.draft)
            XCTAssertNil(defaults.string(forKey: "vayad.accountSlots.active"))
        }
        let original = try XCTUnwrap(defaults.stringArray(forKey: "vayad.accountSlots.v1"))
        XCTAssertEqual(original.count, 3)
        let next = UUID()
        await signIn(app, as: next)
        XCTAssertNil(app.grant)
        XCTAssertTrue(app.message.contains("three accounts"))
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), original)
        XCTAssertNil(defaults.string(forKey: "vayad.accountSlots.active"))
        await signIn(app, as: person)
        XCTAssertEqual(app.grant?.user.id, person)
        app.logout()
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), Array(original.dropFirst()))
        await signIn(app, as: next)
        XCTAssertEqual(app.grant?.user.id, next)
        app.logout()
    }

    func testLogoutBeforeUnlockReleasesOnlyTheSavedAccount() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let slots = AccountSlots(defaults: defaults)
        XCTAssertTrue(slots.reserve(UUID(), paid: true))
        XCTAssertTrue(slots.reserve(UUID(), paid: true))
        let previous = defaults.stringArray(forKey: "vayad.accountSlots.v1")
        XCTAssertTrue(slots.reserve(person, paid: true))
        XCTAssertTrue(slots.isActive(person))
        XCTAssertFalse(String(describing: defaults.persistentDomain(forName: suite)).lowercased().contains(person.uuidString.lowercased()))
        keep()
        let cold = try account(renew: { _ in throw APIError.server(400) })
        XCTAssertTrue(cold.awaitsUnlock)
        cold.logout()
        XCTAssertFalse(vault.holdsSession)
        XCTAssertFalse(slots.isActive(person))
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), previous)
        cold.logout()
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), previous)
    }

    func testLogoutSwitchAndSuspensionAllCancelWeather() async throws {
        for action in ["logout", "switch", "suspend"] {
            let source = TestWeatherLocation()
            let weather = LocalWeather(location: { source }, load: { _, _ in
                XCTFail("Weather should already have stopped")
                throw CancellationError()
            })
            let app = try account(service: ServiceStub.service(Self.provider), weather: weather, renew: { _ in throw APIError.server(400) })
            defer { app.logout() }
            await signIn(app, as: person)
            let grant = try XCTUnwrap(app.grant)
            app.weather.setEnabled(true)
            XCTAssertTrue(source.active)
            app.foreground = false
            XCTAssertFalse(source.active)
            app.foreground = true
            XCTAssertTrue(source.active)
            switch action {
            case "logout": app.logout()
            case "switch": app.useAnotherAccount()
            default: app.suspendForDeletion(grant)
            }
            XCTAssertTrue(source.stopped, action)
            XCTAssertEqual(app.weather.status, .off)
        }
    }

    func testPersonalizedSupportRechecksThePlanAndKeepsPublicContactOnDowngrade() async throws {
        let checks = Counter()
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: {
            await checks.add()
            return await checks.count <= 2
        })
        defer { app.logout() }
        let signedOut = await app.personalizedSupport()
        XCTAssertNil(signedOut)
        await signIn(app, as: person)
        let allowed = await app.personalizedSupport()
        XCTAssertEqual(allowed?.absoluteString, "mailto:support@nasrinai.com?subject=Vayad%20personalized%20support")
        let afterExpiry = await app.personalizedSupport()
        XCTAssertNil(afterExpiry)
        XCTAssertFalse(app.premium)
        let free = await app.personalizedSupport()
        XCTAssertNil(free)
        XCTAssertEqual(SupportMail.contact()?.path, "support@nasrinai.com")
        XCTAssertNotNil(app.grant)
    }

    func testPersonalizedSupportDoesNotUseAStalePlanWhenOffline() async throws {
        let checks = Counter()
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: {
            await checks.add()
            guard await checks.count == 1 else { throw URLError(.notConnectedToInternet) }
            return true
        })
        defer { app.logout() }
        await signIn(app, as: person)
        XCTAssertTrue(app.premium)
        let offline = await app.personalizedSupport()
        XCTAssertNil(offline)
        XCTAssertNotNil(SupportMail.contact())
    }

    func testStoreRefreshBypassesThePlanCacheAndNeverCrossesLogins() async throws {
        let checks = Counter()
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: {
            await checks.add()
            switch await checks.count {
            case 1, 3, 5: return false
            case 2: return true
            default: throw URLError(.notConnectedToInternet)
            }
        })
        defer { app.logout() }
        await signIn(app, as: person)
        let login = try XCTUnwrap(app.grant?.login)
        XCTAssertFalse(app.premium)
        let purchase = await app.refreshStorePlan(for: login)
        XCTAssertEqual(purchase, true)
        XCTAssertTrue(app.premium)
        let revoke = await app.refreshStorePlan(for: login)
        XCTAssertEqual(revoke, false)
        XCTAssertFalse(app.premium)
        let outage = await app.refreshStorePlan(for: login)
        XCTAssertNil(outage)
        app.logout()
        await signIn(app, as: person)
        XCTAssertNotEqual(app.grant?.login, login)
        let late = await app.refreshStorePlan(for: login)
        XCTAssertNil(late)
        let received = await checks.count
        XCTAssertEqual(received, 5)
        XCTAssertFalse(app.premium)
    }

    func testDowngradeKeepsTheOpenInvoiceInTheOnlyFreeSpot() async throws {
        let checks = Counter()
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: {
            await checks.add()
            return await checks.count <= 3
        })
        defer { app.logout() }
        for previous in [UUID(), UUID()] {
            await signIn(app, as: previous)
            XCTAssertEqual(app.grant?.user.id, previous)
            app.useAnotherAccount()
        }
        await signIn(app, as: person)
        let current = try XCTUnwrap(app.draft)
        current.clientName = "River Lane"
        XCTAssertTrue(app.premium)
        app.foreground = false
        app.foreground = true
        await app.recheckPlan()
        XCTAssertFalse(app.premium)
        XCTAssertEqual(app.grant?.user.id, person)
        XCTAssertTrue(app.draft === current)
        XCTAssertEqual(app.draft?.clientName, "River Lane")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
        app.endSignIn()
        await signIn(app, as: person)
        XCTAssertEqual(app.draft?.clientName, "River Lane")
        app.logout()
        let other = UUID()
        await signIn(app, as: other)
        XCTAssertEqual(app.grant?.user.id, other)
        XCTAssertEqual(app.draft?.clientName, "")
    }

    func testSavedSessionCanResumeInAFormerPremiumSpotAfterDowngrade() async throws {
        let slots = AccountSlots(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)))
        XCTAssertTrue(slots.reserve(UUID(), paid: true))
        XCTAssertTrue(slots.reserve(person, paid: true))
        keep()
        let fresh = grant("fresh")
        let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in fresh }, paid: { false })
        defer { app.logout() }
        await app.resume()
        XCTAssertEqual(app.grant?.user.id, person)
        XCTAssertFalse(app.premium)
        XCTAssertTrue(app.staysSignedIn)
        XCTAssertEqual(slots.defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
    }

    func testColdLoginProtectsLegacyWorkEvenFromTheFirstPremiumAccount() async throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let slots = AccountSlots(defaults: defaults)
        let first = UUID()
        for kind in ["invoice", "reminders", "chat"] {
            XCTAssertTrue(slots.reserve(first, paid: true))
            XCTAssertTrue(slots.reserve(person, paid: true))
            // An older install kept only the ordered hashes, with no active owner marker.
            defaults.removeObject(forKey: "vayad.accountSlots.active")
            defaults.removeObject(forKey: "vayad.accountSlots.managed")
            let original = defaults.stringArray(forKey: "vayad.accountSlots.v1")
            let app = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: { false })
            defer { app.logout() }
            switch kind {
            case "invoice": try DraftDisk.standard.write(DeviceDraft(form: written), owner: person)
            case "reminders": try DraftDisk.standard.write(SavedPlan(.first), owner: person)
            default: try ChatDisk.standard.write([Chat(messages: [ChatMessage(.person("Private"))])], owner: person)
            }
            await signIn(app, as: first)
            XCTAssertNil(app.grant, kind)
            XCTAssertNil(app.draft, kind)
            XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), original)
            await signIn(app, as: person)
            XCTAssertEqual(app.grant?.user.id, person, kind)
            XCTAssertFalse(app.premium)
            XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1")?.count, 1)
            switch kind {
            case "invoice": XCTAssertEqual(app.draft?.clientName, "River Lane")
            case "reminders": XCTAssertNotNil(DraftDisk.standard.plan(person))
            default: XCTAssertEqual(try ChatDisk.standard.read(person).count, 1)
            }
        }
    }

    func testRejectedPlanCannotSignOutTheOwnerOfLockedWork() async throws {
        let owner = person
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let app = NativeAccount(service: ServiceStub.service(Self.provider), vault: vault, slots: AccountSlots(defaults: defaults),
                                checks: .init(renew: { _, _ in throw APIError.server(400) }, validate: { _, grant in grant },
                                              subscribed: { _, grant in
                                                  guard grant.user.id == owner else { throw APIError.server(403) }
                                                  return false
                                              }, wasEnded: { _, _ in true }))
        defer { app.logout() }
        await signIn(app, as: person)
        app.draft?.clientName = "River Lane"
        app.endSignIn()
        let original = defaults.stringArray(forKey: "vayad.accountSlots.v1")
        await signIn(app, as: UUID())
        for _ in 0..<10 { await Task.yield() }
        XCTAssertNil(app.grant)
        XCTAssertEqual(app.draft?.owner, owner)
        XCTAssertEqual(defaults.stringArray(forKey: "vayad.accountSlots.v1"), original)
        XCTAssertEqual(DraftDisk.standard.read(owner)?.form?.client, "River Lane")
        await signIn(app, as: owner)
        XCTAssertEqual(app.draft?.clientName, "River Lane")
    }

    /// Free has room for one account. Someone who is turned away takes nothing from the one who was here.
    func testAnAccountThatFindsNoRoomTakesNothing() async throws {
        vault.refusesToSave = true
        let account = try account(service: ServiceStub.service(Self.provider), renew: { _ in throw APIError.server(400) }, paid: { false })
        await signIn(account, as: person)
        account.draft?.clientName = "River Lane"
        await account.grant?.checkResponse(401)
        await signIn(account, as: UUID())
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.message.hasPrefix("Free allows one account on this device."))
        await signIn(account, as: person)
        XCTAssertEqual(account.draft?.clientName, "River Lane")
        account.logout()
    }

    /// "Sign out other devices" is for a lost phone. While the sign-in there is still good, the provider says that someone
    /// ended it, and then its records go. The same goes for an account that was deleted.
    func testASignInEndedFromAnotherDeviceTakesItsRecordsAlong() async throws {
        for code in [#"{"code":"session_not_found"}"#, #"{"code":403,"error_code":"user_not_found"}"#] {
            keep()
            let fresh = grant("fresh", refresh: "second")
            let service = ServiceStub.service { $0.request.url?.path == "/auth/v1/user" ? .init(status: 403, body: code) : .init(status: 401) }
            let account = try account(service: service, renew: { token in
                guard token == "saved" else { throw APIError.server(400) }
                return fresh
            })
            await account.resume()
            account.draft?.clientName = "River Lane"
            account.draft?.flush()
            let open = try XCTUnwrap(account.grant)
            try? await account.service.vayad(.get, "/api/v1/one", grant: open)
            XCTAssertNil(account.grant)
            for _ in 0..<40 where account.draft != nil { try await Task.sleep(for: .milliseconds(50)) }
            XCTAssertNil(account.draft)
            XCTAssertNil(DraftDisk.standard.read(person))
            XCTAssertEqual(account.message, "Your sign-in ended. Sign in again to go on.")
        }
    }

    /// One mistyped digit was answered with "Check your connection or try another sign-in method".
    func testAMistypedCodeSaysToCheckTheDigits() async throws {
        let refusing = ServiceStub.service { _ in .init(status: 403, body: #"{"code":403,"error_code":"otp_expired","msg":"Token has expired or is invalid"}"#) }
        let account = try account(service: refusing, renew: { _ in throw APIError.server(400) })
        await signIn(account, as: person)
        XCTAssertNil(account.grant)
        XCTAssertEqual(account.message, "That code didn’t work. Check the digits, or send a new one.")
        let down = try self.account(service: ServiceStub.service { _ in throw URLError(.notConnectedToInternet) }, renew: { _ in throw APIError.server(400) })
        await signIn(down, as: person)
        XCTAssertEqual(down.message, "Couldn’t sign in. Check your connection or try another sign-in method.")
    }

    func testAnEnrolledSecondFactorIsStillAsked() async throws {
        keep()
        let factor = AccountService.Factor(id: UUID(), factor_type: "totp", status: "verified")
        let weak = grant("weak", factors: [factor])
        let account = try account(renew: { _ in weak })
        await account.resume()
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.needsFactor)
        let claims = Data(#"{"aal":"aal2"}"#.utf8).base64EncodedString().replacingOccurrences(of: "=", with: "")
        XCTAssertEqual(grant("header.\(claims).signature").assurance, "aal2")
        XCTAssertNil(grant("opaque").assurance)
    }

    func testRunningOutLocksAndKeepsTheDraftForTheSamePerson() async throws {
        keep()
        let short = grant("short", lasts: 1), later = grant("later", refresh: "third")
        let account = try account(renew: { $0 == "saved" ? short : later })
        account.foreground = false
        await account.resume()
        let draft = try XCTUnwrap(account.draft)
        draft.clientName = "River Lane"
        let permit = draft.exportPermit
        try await Task.sleep(for: .seconds(1.3))
        account.expireIfNeeded()
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.awaitsUnlock, "It asks for Face ID and never renews by itself after running out")
        XCTAssertFalse(permit.isValid)
        await account.resume()
        XCTAssertEqual(account.grant?.access_token, "later")
        XCTAssertTrue(account.draft === draft)
        XCTAssertEqual(account.draft?.clientName, "River Lane")
        XCTAssertFalse(permit.isValid, "A share opened before the lock stays closed")
        XCTAssertEqual(account.draft?.exportPermit.isValid, true)
        account.logout()
        XCTAssertNil(account.draft)
    }

    /// The buttons on the locked page sign out, and that clears this device. Nobody can tell yet what the file holds.
    func testALockedAccountSaysThatSomethingWouldBeLost() async throws {
        DraftDisk.standard.eraseAll()
        ChatDisk.standard.eraseAll()
        keep()
        let fresh = grant("fresh", refresh: "second")
        XCTAssertTrue(try account(renew: { _ in fresh }).deviceOnly.isEmpty, "Nothing is here, so nobody has to be asked")
        try DraftDisk.standard.write(DeviceDraft(name: "Dirk Studio"), owner: person)
        let account = try account(renew: { _ in fresh })
        XCTAssertNil(account.draft)
        XCTAssertTrue(account.deviceOnly.isLocked)
        await account.resume()
        XCTAssertFalse(account.deviceOnly.isLocked)
        XCTAssertEqual(account.deviceOnly.lines, [], "Premium keeps the name in the account")
        account.draft?.clientName = "River Lane"
        XCTAssertEqual(account.deviceOnly.lines, ["Your open invoice"])
        let chat = Chat(messages: [ChatMessage(.person("Invoice River Lane"))])
        try ChatDisk.standard.write([chat], owner: person)
        account.signOut()
        XCTAssertTrue(account.deviceOnly.isEmpty)
        XCTAssertFalse(ChatDisk.standard.holdsSomething)
    }

    func testItRenewsByItselfWhileOpen() async throws {
        keep()
        let short = grant("short", lasts: 2), later = grant("later", refresh: "third")
        let account = try account(renew: { $0 == "saved" ? short : later })
        account.foreground = true
        await account.resume()
        let draft = try XCTUnwrap(account.draft)
        let permit = draft.exportPermit
        for _ in 0..<40 where account.grant?.access_token != "later" { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(account.grant?.access_token, "later")
        XCTAssertEqual(vault.saved?.refreshToken, "third")
        XCTAssertTrue(account.draft === draft)
        try await Task.sleep(for: .seconds(1.2))
        XCTAssertTrue(permit.isValid, "An open share carries on after a renewal")
        account.logout()
        XCTAssertFalse(permit.isValid)
    }

    func testWithoutAPasscodeNothingIsKept() async throws {
        keep()
        vault.refusesToSave = true
        let fresh = grant("fresh")
        let account = try account(renew: { _ in fresh })
        await account.resume()
        XCTAssertNotNil(account.grant)
        XCTAssertFalse(account.staysSignedIn)
        account.logout()
        XCTAssertFalse(account.awaitsUnlock)
    }

    func testAnUnauthorizedReplyLocksInsteadOfForgetting() async throws {
        keep()
        let fresh = grant("fresh", refresh: "second")
        let account = try account(renew: { _ in fresh })
        await account.resume()
        await account.grant?.checkResponse(401)
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.awaitsUnlock)
        XCTAssertEqual(vault.saved?.refreshToken, "second")
    }

    func testAWorkspaceLockOnResumeOrForegroundReplacesTheSavedSession() async throws {
        for suspendedAtOpening in [true, false] {
            keep()
            let fresh = grant("fresh")
            let checks = Counter()
            let account = try account(service: ServiceStub.service { _ in .init(status: 404) }, renew: { _ in fresh }, paid: {
                await checks.add()
                let count = await checks.count
                if suspendedAtOpening || count > 1 { throw APIError.server(423) }
                return true
            })
            await account.resume()
            if !suspendedAtOpening {
                XCTAssertTrue(account.premium)
                account.foreground = false
                account.foreground = true
                await account.recheckPlan()
            }
            XCTAssertEqual(account.deletionGrant?.user.id, person)
            XCTAssertNil(account.deletionGrant?.refresh_token)
            XCTAssertNil(account.grant)
            XCTAssertFalse(account.premium)
            XCTAssertFalse(account.awaitsUnlock)
            XCTAssertFalse(account.setupOffered)
            XCTAssertNil(vault.saved)
            account.endSignIn()
        }
    }

    func testAWorkspaceLockAfterRenewalUsesTheReplacementForDeletionOnly() async throws {
        keep()
        let old = grant("old"), renewed = grant("renewed")
        let service = ServiceStub.service { .init(status: $0.token == "Bearer old" ? 401 : 423) }
        let account = try account(service: service, renew: { $0 == "saved" ? old : renewed })
        await account.resume()
        let open = try XCTUnwrap(account.grant)
        try? await service.vayad(.get, "/api/v1/personal/clients", grant: open)
        XCTAssertEqual(account.deletionGrant?.access_token, "renewed")
        XCTAssertNil(account.grant)
        XCTAssertNil(vault.saved)
        account.endSignIn()
    }

    /// The first total is asked for before any page has opened. It has to reach the account's own service too.
    func testTheInvoiceAsksTheServiceOfItsAccount() async throws {
        keep()
        let fresh = grant("fresh")
        let account = try account(service: ServiceStub.service { _ in .init(status: 503) }, renew: { _ in fresh })
        await account.resume()
        for _ in 0..<50 where ServiceStub.requests.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(ServiceStub.requests.first?.request.url?.path, "/api/v1/draft/invoice-totals")
        account.logout()
    }

    /// What was asked apart from the total, which an open invoice asks for by itself, and apart from who ended a sign-in.
    private var asked: [ServiceStub.Seen] {
        ServiceStub.requests.filter { !["/api/v1/draft/invoice-totals", "/auth/v1/user"].contains($0.request.url?.path) }
    }

    /// The service refuses "fresh" and accepts every other sign-in.
    private func refusingService() -> AccountService {
        ServiceStub.service { $0.token == "Bearer fresh" ? .init(status: 401, body: #"{"detail":"Verified session required"}"#) : .init(status: 204) }
    }

    func testRefusedRequestsShareOneRenewalAndRepeatOnce() async throws {
        keep()
        let fresh = grant("fresh", refresh: "second"), later = grant("later", refresh: "third")
        let renewals = Counter()
        let account = try account(service: refusingService(), renew: { token in
            await renewals.add()
            guard token != "saved" else { return fresh }
            try await Task.sleep(for: .milliseconds(100))
            return later
        })
        await account.resume()
        let service = account.service, open = try XCTUnwrap(account.grant)
        async let first: Void = service.vayad(.get, "/api/v1/one", grant: open)
        async let second: Void = service.vayad(.post, "/api/v1/two", grant: open)
        _ = try await (first, second)
        XCTAssertEqual(account.grant?.access_token, "later")
        XCTAssertEqual(vault.saved?.refreshToken, "third")
        // A request that still holds the old sign-in finds the new one without another renewal.
        try await service.vayad(.get, "/api/v1/three", grant: open)
        let count = await renewals.count
        XCTAssertEqual(count, 2, "Once to open, once for all three requests")
        XCTAssertEqual(asked.count, 6)
        account.logout()
    }

    func testASecondRefusalLocks() async throws {
        keep()
        let fresh = grant("fresh", refresh: "second"), later = grant("later", refresh: "third")
        let service = ServiceStub.service { _ in .init(status: 401) }
        let account = try account(service: service, renew: { $0 == "saved" ? fresh : later })
        await account.resume()
        let open = try XCTUnwrap(account.grant)
        do {
            try await service.vayad(.get, "/api/v1/one", grant: open)
            XCTFail("The service refused twice")
        } catch { XCTAssertEqual(error as? APIError, .server(401)) }
        XCTAssertEqual(asked.count, 2)
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.awaitsUnlock)
        XCTAssertEqual(vault.saved?.refreshToken, "third")
    }

    func testASignInThatIsNotKeptEndsOnTheFirstRefusal() async throws {
        keep()
        vault.refusesToSave = true
        let fresh = grant("fresh"), service = refusingService()
        let account = try account(service: service, renew: { _ in fresh })
        await account.resume()
        let open = try XCTUnwrap(account.grant)
        do {
            try await service.vayad(.get, "/api/v1/one", grant: open)
            XCTFail("The service refused")
        } catch { XCTAssertEqual(error as? APIError, .server(401)) }
        XCTAssertEqual(ServiceStub.requests.filter { $0.request.url?.path == "/api/v1/one" }.count, 1)
        XCTAssertNil(account.grant)
        XCTAssertFalse(account.awaitsUnlock)
    }
}

private actor Counter {
    private(set) var count = 0
    func add() { count += 1 }
}

extension SessionTests {
    private func codeAccount(_ answers: @escaping ServiceStub.Handler) throws -> NativeAccount {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        return NativeAccount(service: ServiceStub.service(answers), vault: vault, slots: AccountSlots(defaults: defaults))
    }

    func testEmailCodeValidatesTheOwnerAndPlanThenReopensWithoutAnotherCode() async throws {
        let id = person.uuidString, email = id + "@example.test"
        let first = UUID().uuidString, refresh = UUID().uuidString, replacement = UUID().uuidString
        let handler: ServiceStub.Handler = { seen in
            switch seen.request.url?.path {
            case "/auth/v1/otp":
                XCTAssertEqual(seen.json?["email"] as? String, email)
                XCTAssertEqual(seen.json?["create_user"] as? Bool, true)
                XCTAssertNil(seen.token)
                return .init(body: "{}")
            case "/auth/v1/verify", "/auth/v1/token":
                let renewing = seen.request.url?.path == "/auth/v1/token"
                if renewing {
                    XCTAssertEqual(seen.request.url?.query, "grant_type=refresh_token")
                    XCTAssertEqual(seen.json as? [String:String], ["refresh_token": refresh])
                } else {
                    XCTAssertEqual(seen.request.url?.host, AccountService.accounts.host)
                    XCTAssertEqual(seen.request.url?.scheme, "https")
                    XCTAssertEqual(seen.request.httpMethod, "POST")
                    XCTAssertEqual(seen.request.cachePolicy, .reloadIgnoringLocalCacheData)
                    XCTAssertNil(seen.token)
                    XCTAssertEqual(seen.json as? [String:String], ["email": email, "token": "123456", "type": "email"])
                }
                return .init(body: """
                {"access_token":"\(first)","refresh_token":"\(renewing ? replacement : refresh)","expires_in":600,"user":{"id":"\(id)"}}
                """)
            case "/auth/v1/user":
                XCTAssertTrue(seen.token == "Bearer " + first)
                return .init(body: "{\"id\":\"\(id)\",\"email\":\"\(email)\"}")
            case "/api/v1/capabilities":
                XCTAssertTrue(seen.token == "Bearer " + first)
                XCTAssertEqual(seen.request.value(forHTTPHeaderField: "X-Vayad-Workspace"), "personal")
                return .init(body: #"{"verified_identity":true,"premium_designs":true}"#)
            case "/auth/v1/logout": return .init(status: 204)
            default: return .init(status: 404)
            }
        }
        let original = try codeAccount(handler)
        await original.authenticate("/auth/v1/otp", body: ["email": email])
        XCTAssertNil(original.grant)
        XCTAssertEqual(original.codeEmail, email)
        await signIn(original, as: person)
        XCTAssertEqual(original.grant?.user.id, person)
        XCTAssertEqual(original.draft?.owner, person)
        XCTAssertTrue(original.premium)
        XCTAssertNil(original.codeEmail)
        XCTAssertTrue(vault.saved?.refreshToken == refresh)
        XCTAssertNil(vault.saved?.appleIdentifier)
        XCTAssertEqual(ServiceStub.requests.prefix(4).compactMap { $0.request.url?.path },
                       ["/auth/v1/otp", "/auth/v1/verify", "/auth/v1/user", "/api/v1/capabilities"])
        XCTAssertFalse(ServiceStub.requests.dropFirst(2).contains { $0.json?["token"] != nil })

        let reopened = try codeAccount(handler)
        await reopened.resume()
        XCTAssertEqual(reopened.grant?.user.id, person)
        XCTAssertTrue(reopened.premium)
        XCTAssertTrue(vault.saved?.refreshToken == replacement)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/auth/v1/verify" })
        reopened.logout()
        XCTAssertNil(vault.saved)
        XCTAssertNil(reopened.draft)
        XCTAssertNil(reopened.grant)
        XCTAssertFalse(reopened.premium)
        XCTAssertFalse(reopened.awaitsUnlock)
        // Let the asynchronous revocation finish before another test installs its service.
        for _ in 0..<50 where !ServiceStub.requests.contains(where: { $0.request.url?.path == "/auth/v1/logout" }) {
            try await Task.sleep(for: .milliseconds(20))
        }
        XCTAssertEqual(ServiceStub.requests.filter { $0.request.url?.path == "/auth/v1/logout" }.count, 1)
    }

    func testFailedCodeRequestsNeverRetryOrExposeProviderDetails() async throws {
        let secret = UUID().uuidString, address = person.uuidString + "@example.test"
        for status in [400, 401, 403, 422, 429] {
            let app = try codeAccount { _ in .init(status: status, body: "{\"message\":\"\(secret)\"}") }
            await app.authenticate("/auth/v1/otp", body: ["email": address])
            XCTAssertNil(app.grant)
            XCTAssertNil(app.draft)
            XCTAssertNil(app.codeEmail)
            XCTAssertFalse(app.premium)
            XCTAssertNil(vault.saved)
            XCTAssertFalse(app.message.isEmpty || app.message.contains(secret) || app.message.contains(address))
            XCTAssertEqual(app.message.contains("Too many attempts"), status == 429)
            XCTAssertEqual(ServiceStub.requests.compactMap { $0.request.url?.path }, ["/auth/v1/otp"])
        }
    }

    func testDeletionNeedsANewCodeForAnExistingAccount() async throws {
        let app = try codeAccount { _ in .init(body: "{}") }
        let address = person.uuidString + "@example.test"
        await app.authenticate("/auth/v1/otp", body: ["email": address])
        XCTAssertEqual(app.codeEmail, address)
        app.startDeletion()
        XCTAssertTrue(app.deletionOnly)
        XCTAssertNil(app.codeEmail)
        await signIn(app, as: person)
        XCTAssertNil(app.deletionGrant)
        await app.authenticate("/auth/v1/otp", body: ["email": address])
        XCTAssertEqual(ServiceStub.requests.compactMap { $0.request.url?.path }, ["/auth/v1/otp", "/auth/v1/otp"])
        XCTAssertEqual(ServiceStub.requests.compactMap { $0.json?["create_user"] as? Bool }, [true, false])
    }

    func testEmailCodeUsesTheVerifiedUserAndNeverTakesPremiumFromMetadata() async throws {
        let id = person.uuidString
        for mode in ["swapped", "factor", "unverified", "free"] {
            let app = try codeAccount { seen in
                switch seen.request.url?.path {
                case "/auth/v1/verify":
                    return .init(body: """
                    {"access_token":"\(UUID())","expires_in":600,"user":{"id":"\(id)","user_metadata":{"premium":true}}}
                    """)
                case "/auth/v1/user":
                    let owner = mode == "swapped" ? UUID().uuidString : id
                    let factor = mode == "factor" ? """
                    {"id":"\(UUID())","status":"verified","factor_type":"totp"}
                    """ : ""
                    return .init(body: "{\"id\":\"\(owner)\",\"factors\":[\(factor)]}")
                case "/api/v1/capabilities":
                    return .init(body: mode == "unverified" ? #"{"verified_identity":false,"premium_designs":true}"#
                                                           : #"{"verified_identity":true,"premium_designs":false}"#)
                default: return .init(status: 404)
                }
            }
            await signIn(app, as: person)
            XCTAssertEqual(app.needsFactor, mode == "factor")
            XCTAssertEqual(app.needsPlan, mode == "unverified")
            XCTAssertEqual(app.grant?.user.id, mode == "free" ? person : nil)
            XCTAssertEqual(app.draft?.owner, mode == "free" ? person : nil)
            XCTAssertFalse(app.premium)
            XCTAssertNil(vault.saved)
            if mode == "factor" || mode == "swapped" {
                XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/api/v1/capabilities" })
            }
        }
    }
}

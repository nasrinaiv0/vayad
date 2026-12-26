import LocalAuthentication
import XCTest
@testable import Vayad

/// Adding and removing an authenticator app, against made-up answers.
@MainActor final class AuthenticatorTests: XCTestCase {
    private final class Pocket: SessionVault, @unchecked Sendable {
        var saved: SavedSession?
        init(_ person: UUID) { saved = SavedSession(refreshToken: "first", person: person, appleIdentifier: nil) }
        var holdsSession: Bool { saved != nil }
        func save(_ session: SavedSession) -> Bool { saved = session; return true }
        func open(_ context: LAContext?) async throws -> SavedSession? { saved }
        func erase() { saved = nil }
    }
    /// What the sign-in service knows. A wrong code, or no connection, is chosen by the test.
    private final class World: @unchecked Sendable {
        private let lock = NSLock()
        private var kept: [String: String] = [:]
        var status: String? { get { lock.withLock { kept["status"] } } set { lock.withLock { kept["status"] = newValue } } }
        var isSlow: Bool { get { lock.withLock { kept["slow"] != nil } } set { lock.withLock { kept["slow"] = newValue ? "" : nil } } }
        var isOffline: Bool { get { lock.withLock { kept["offline"] != nil } } set { lock.withLock { kept["offline"] = newValue ? "" : nil } } }
    }

    private let person = UUID(), factor = UUID(), suite = "vayad-tests." + UUID().uuidString
    private let world = World()
    private lazy var vault = Pocket(person)

    override func tearDown() async throws { UserDefaults().removePersistentDomain(forName: suite) }

    nonisolated private static func answer(_ seen: ServiceStub.Seen, _ world: World, person: UUID, factor: UUID, link: String) throws -> ServiceStub.Answer {
        if world.isOffline { throw URLError(.notConnectedToInternet) }
        let one = "/auth/v1/factors/" + factor.uuidString.lowercased()
        let user = "{\"id\":\"\(person)\",\"factors\":[" + (world.status.map { "{\"id\":\"\(factor)\",\"factor_type\":\"totp\",\"status\":\"\($0)\"}" } ?? "") + "]}"
        switch (seen.request.httpMethod ?? "", seen.request.url?.path ?? "") {
        case ("GET", "/auth/v1/user"): return .init(body: user)
        case ("POST", "/auth/v1/factors"):
            guard seen.json as? [String: String] == ["factor_type": "totp", "issuer": "Vayad"] else { return .init(status: 422) }
            world.status = "unverified"
            return .init(body: "{\"id\":\"\(factor)\",\"type\":\"totp\",\"totp\":{\"qr_code\":\"<svg/>\",\"secret\":\"SAMPLEKEY\",\"uri\":\"\(link)\"}}")
        case ("POST", one + "/challenge"):
            if world.isSlow { Thread.sleep(forTimeInterval: 0.4) }
            return .init(body: "{\"id\":\"\(UUID())\"}")
        case ("POST", one + "/verify"):
            guard seen.json?["code"] as? String == "123456" else { return .init(status: 422, body: #"{"msg":"Invalid TOTP code entered"}"#) }
            world.status = "verified"
            return .init(body: "{\"access_token\":\"strong\",\"expires_in\":3600,\"refresh_token\":\"second\",\"user\":\(user)}")
        case ("DELETE", one):
            world.status = nil
            return .init(body: "{\"id\":\"\(factor)\"}")
        default: return .init(status: 404)
        }
    }

    private func open(link: String = "otpauth://totp/Vayad:dirk?secret=SAMPLEKEY&issuer=Vayad") async throws -> NativeAccount {
        let (world, person, factor) = (world, person, factor)
        let first = AccountService.Grant(access_token: "weak", expiresAt: Date().addingTimeInterval(600), user: .init(id: person, email: nil, factors: nil), refresh_token: "first")
        let account = NativeAccount(service: ServiceStub.service { try Self.answer($0, world, person: person, factor: factor, link: link) }, vault: vault,
                                    slots: AccountSlots(defaults: try XCTUnwrap(UserDefaults(suiteName: suite))),
                                    checks: .init(renew: { _, _ in first }, validate: { _, grant in grant }, subscribed: { _, _ in false }))
        await account.resume()
        XCTAssertEqual(account.grant?.access_token, "weak")
        return account
    }

    func testOneRightCodeAddsItAndTheStrongerSignInTakesOver() async throws {
        let account = try await open(), desk = AuthenticatorDesk()
        defer { account.logout() }
        let draft = try XCTUnwrap(account.draft)
        await desk.load(account)
        XCTAssertEqual(desk.phase, .ready)
        XCTAssertTrue(desk.authenticators.isEmpty)
        await desk.start(account)
        XCTAssertEqual(desk.setup?.key, "SAMPLEKEY")
        XCTAssertEqual(desk.setup?.link.scheme, "otpauth")
        XCTAssertNil(desk.said)

        await desk.confirm("000000", account)
        XCTAssertEqual(desk.said, .init(words: "Could not verify that code. Check your authenticator and try again.", isProblem: true))
        XCTAssertNotNil(desk.setup, "The key is still needed")
        XCTAssertEqual(account.grant?.access_token, "weak")
        XCTAssertEqual(vault.saved?.refreshToken, "first")

        await desk.confirm("123456", account)
        XCTAssertNil(desk.setup)
        XCTAssertEqual(desk.said, .init(words: "Authenticator added. You need it the next time you sign in."))
        XCTAssertEqual(desk.authenticators.map(\.status), ["verified"])
        // The page, the draft and the next opening of the app all go on with the new sign-in.
        XCTAssertEqual(account.grant?.access_token, "strong")
        XCTAssertEqual(vault.saved?.refreshToken, "second")
        XCTAssertTrue(account.draft === draft)
        XCTAssertEqual(ServiceStub.requests.last?.token, "Bearer strong")
    }

    func testCancellingAndRemovingSayWhatHappened() async throws {
        let account = try await open(), desk = AuthenticatorDesk()
        defer { account.logout() }
        await desk.load(account)
        await desk.start(account)
        await desk.remove(factor, account)
        XCTAssertNil(desk.setup)
        XCTAssertEqual(desk.said, .init(words: "Setup cancelled."))
        XCTAssertNil(world.status)

        world.status = "verified"
        await desk.load(account)
        await desk.remove(factor, account)
        XCTAssertEqual(desk.said, .init(words: "Authenticator removed."))
        XCTAssertTrue(desk.authenticators.isEmpty)
    }

    func testALostConnectionChangesNothing() async throws {
        let account = try await open(), desk = AuthenticatorDesk()
        defer { account.logout() }
        world.isOffline = true
        await desk.load(account)
        XCTAssertEqual(desk.phase, .failed)
        world.isOffline = false
        await desk.load(account)
        XCTAssertEqual(desk.phase, .ready)
        await desk.start(account)
        world.isOffline = true
        await desk.confirm("123456", account)
        XCTAssertEqual(desk.said, .init(words: "Vayad couldn’t reach the sign-in service. Try again.", isProblem: true))
        XCTAssertNotNil(desk.setup)
        XCTAssertFalse(desk.isBusy)
    }

    func testOnlyAnAuthenticatorLinkIsOffered() async throws {
        let account = try await open(link: "https://example.test/setup"), desk = AuthenticatorDesk()
        defer { account.logout() }
        await desk.start(account)
        XCTAssertNil(desk.setup)
        XCTAssertEqual(desk.said, .init(words: "Setup didn’t start. Try again, or write to support.", isProblem: true))
    }

    func testACodeThatArrivesAfterALockIsNotLost() async throws {
        let account = try await open()
        world.isSlow = true
        let refused = try XCTUnwrap(account.grant?.onUnauthorized)
        let new = AccountService.Factor(id: factor, factor_type: "totp", status: "unverified")
        let work = Task { try await account.confirm(new, code: "123456") }
        try await Task.sleep(for: .milliseconds(150))
        refused()
        XCTAssertTrue(account.awaitsUnlock)
        try await work.value
        XCTAssertNil(account.grant, "It stays locked")
        XCTAssertEqual(vault.saved?.refreshToken, "second", "The old token no longer opens the account")
        account.logout()
    }
}

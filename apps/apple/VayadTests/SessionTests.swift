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

    private func account(renew: @escaping @Sendable (String) async throws -> AccountService.Grant,
                         paid: @escaping @Sendable () async throws -> Bool = { true }) throws -> NativeAccount {
        let slots = AccountSlots(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)))
        return NativeAccount(vault: vault, slots: slots, checks: .init(
            renew: { _, token in try await renew(token) }, validate: { _, grant in grant }, subscribed: { _, _ in try await paid() }))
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
            let account = try account(renew: { _ in throw APIError.server(status) })
            await account.resume()
            XCTAssertFalse(vault.holdsSession)
            XCTAssertFalse(account.awaitsUnlock)
            XCTAssertFalse(account.message.isEmpty)
        }
        keep()
        let other = grant("other", for: UUID())
        let account = try account(renew: { _ in other })
        await account.resume()
        XCTAssertNil(account.grant)
        XCTAssertFalse(vault.holdsSession)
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
}

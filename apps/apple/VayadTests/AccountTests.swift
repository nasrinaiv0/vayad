import XCTest
@testable import Vayad

final class AccountTests: XCTestCase {
    func testOnlyPublicClientKeysAreAccepted() {
        XCTAssertFalse(AccountService.accepts("sb_secret_fake"))
        XCTAssertFalse(AccountService.accepts("$(VAYAD_AUTH_KEY)"))
        XCTAssertFalse(AccountService.accepts("sb_publishable_α"))
        XCTAssertTrue(AccountService.accepts("sb_publishable_test"))
    }

    func testSignedRequestsRequireTheSameOriginAsTheBuild() {
        XCTAssertTrue(AccountService.allowsSignIn("https://vayad.nasrinai.com"))
        for origin in [nil, "", "http://127.0.0.1:8765", "https://staging.example.test",
                       "https://vayad.nasrinai.com.example.test", "https://vayad.nasrinai.com?"] {
            XCTAssertFalse(AccountService.allowsSignIn(origin))
        }
    }

    func testUnverifiedFactorDoesNotBlockButEnrolledFactorRequiresChallenge() throws {
        let data = Data(#"{"id":"11111111-1111-4111-8111-111111111111","factors":[{"status":"unverified","factor_type":"totp","id":"22222222-2222-4222-8222-222222222222"}]}"#.utf8)
        let decoder = JSONDecoder()
        XCTAssertNil(try decoder.decode(AccountService.Person.self, from:data).enrolled)
        let enrolled = String(decoding:data, as:UTF8.self).replacingOccurrences(of:"unverified", with:"verified")
        XCTAssertNotNil(try decoder.decode(AccountService.Person.self, from:Data(enrolled.utf8)).enrolled)
    }
}

extension AccountTests {
    func testOnlyVerifiedReportsCanDecideThePlan() throws {
        XCTAssertTrue(try AccountService.subscription(Data(#"{"verified_identity":true,"premium_designs":true}"#.utf8)))
        XCTAssertFalse(try AccountService.subscription(Data(#"{"verified_identity":true,"premium_designs":false}"#.utf8)))
        for invalid in [#"{"premium_designs":true}"#, #"{"verified_identity":true,"premium_designs":1}"#,
                        #"{"verified_identity":true,"premium_designs":"true"}"#,
                        #"{"verified_identity":false,"premium_designs":false}"#, #"{"premium":true}"#, "null"] {
            XCTAssertThrowsError(try AccountService.subscription(Data(invalid.utf8)))
        }
    }

    func testAnonymousUsersCannotSupplyAnAccountOrGrant() throws {
        let id = UUID().uuidString
        let person = #"{"id":"\#(id)","is_anonymous":true}"#
        let grant = #"{"access_token":"test","expires_in":300,"user":\#(person)}"#
        let decoder = JSONDecoder()
        XCTAssertThrowsError(try decoder.decode(AccountService.Person.self, from:Data(person.utf8)))
        XCTAssertThrowsError(try AccountService.Grant.issued(Data(grant.utf8), requestedAt:Date()))
        let known = person.replacingOccurrences(of:"true", with:"false")
        XCTAssertEqual(try decoder.decode(AccountService.Person.self, from:Data(known.utf8)).id.uuidString, id)
    }

    func testProviderDeadlineIncludesNetworkTimeAndCannotExtendAnExpiredSession() throws {
        let id = UUID()
        let start = Date().addingTimeInterval(-20)
        let expiry = Int(start.timeIntervalSince1970) + 90
        let payload = #"{"access_token":"test","expires_in":300,"expires_at":\#(expiry),"user":{"id":"\#(id)"}}"#
        let issued = try AccountService.Grant.issued(Data(payload.utf8), requestedAt:start)
        XCTAssertEqual(issued.expiresAt.timeIntervalSince1970, Double(expiry), accuracy:0.001)
        let slow = try AccountService.Grant.issued(Data(payload.utf8), requestedAt:start.addingTimeInterval(-250))
        XCTAssertEqual(slow.expiresAt, start.addingTimeInterval(50))
        XCTAssertThrowsError(try AccountService.Grant.issued(Data(payload.utf8), requestedAt:start.addingTimeInterval(-400)))
        let expired = payload.replacingOccurrences(of:String(expiry), with:"1")
        XCTAssertThrowsError(try AccountService.Grant.issued(Data(expired.utf8), requestedAt:Date()))
    }

    func testSecondFactorRequiresTheSameAccountAndItsOwnDeadline() throws {
        let owner = AccountService.Person(id:UUID(), email:nil, factors:nil)
        let start = Date()
        let data = Data(#"{"access_token":"second","expires_in":90}"#.utf8)
        let issued = try AccountService.Grant.issued(data, requestedAt:start, matching:owner)
        XCTAssertEqual(issued.expiresAt, start.addingTimeInterval(90))
        XCTAssertEqual(issued.user.id, owner.id)
        XCTAssertThrowsError(try AccountService.Grant.issued(data, requestedAt:start))
        let other = #"{"access_token":"other","expires_in":90,"user":{"id":"\#(UUID())"}}"#
        XCTAssertThrowsError(try AccountService.Grant.issued(Data(other.utf8), requestedAt:start, matching:owner))
        let expired = Data(#"{"access_token":"second","expires_in":90,"expires_at":1}"#.utf8)
        XCTAssertThrowsError(try AccountService.Grant.issued(expired, requestedAt:start, matching:owner))
    }

    @MainActor func testDeviceSlotsHaveNoRecoverableIdentityOrCredential() throws {
        let suite = "vayad-tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName:suite))
        defer { defaults.removePersistentDomain(forName:suite) }
        let accounts = AccountSlots(defaults:defaults)
        let first = UUID(), second = UUID(), third = UUID(), fourth = UUID()
        XCTAssertTrue(accounts.reserve(first, paid:false))
        XCTAssertTrue(accounts.reserve(first, paid:false))
        XCTAssertFalse(accounts.reserve(second, paid:false))
        XCTAssertTrue(accounts.reserve(second, paid:true))
        XCTAssertTrue(accounts.reserve(third, paid:true))
        XCTAssertFalse(accounts.reserve(fourth, paid:true))
        XCTAssertFalse(accounts.reserve(second, paid:false))
        XCTAssertFalse(String(describing:defaults.persistentDomain(forName:suite)).lowercased()
                       .contains(first.uuidString.lowercased()))
        accounts.remove(first)
        XCTAssertTrue(accounts.reserve(second, paid:false))
        XCTAssertTrue(accounts.reserve(fourth, paid:true))
    }
}

extension AccountTests {
    func testAppleReturnIsBoundToTheLatestSingleAttempt() throws {
        let now = Date()
        var signIn = AppleSignInAttempt()
        let first = signIn.begin(now:now)
        let second = signIn.begin(now:now)
        XCTAssertNotEqual(first.state, second.state)
        XCTAssertNotEqual(first.nonce, second.nonce)
        let token = Data("synthetic-provider-reply".utf8)
        XCTAssertNil(signIn.consume(returnedState:first.state, identity:token, now:now))
        let reply = try XCTUnwrap(signIn.consume(returnedState:second.state, identity:token, now:now))
        XCTAssertEqual(reply, ["nonce":second.nonce, "id_token":"synthetic-provider-reply", "provider":"apple"])
        XCTAssertNil(signIn.consume(returnedState:second.state, identity:token, now:now))
    }

    func testAppleReturnCannotResurrectCancelledOrExpiredLogin() {
        var signIn = AppleSignInAttempt()
        let token = Data("test".utf8)
        let now = Date()
        let cancelled = signIn.begin(now:now)
        signIn.cancel(state:cancelled.state)
        XCTAssertNil(signIn.consume(returnedState:cancelled.state, identity:token, now:now))
        let expired = signIn.begin(now:now)
        XCTAssertNil(signIn.consume(returnedState:expired.state, identity:token, now:now.addingTimeInterval(601)))
        let blank = signIn.begin(now:now)
        XCTAssertNil(signIn.consume(returnedState:blank.state, identity:Data(), now:now))
        XCTAssertNil(signIn.consume(returnedState:blank.state, identity:token, now:now))
        _ = signIn.begin(now:now)
        XCTAssertNil(signIn.consume(returnedState:nil, identity:token, now:now))
    }

    /// The verifier and its challenge from RFC 7636, appendix B. This one needs the system's SHA-256.
    func testGoogleChallengeIsTheHashOfItsVerifier() {
        let request = GoogleSignInAttempt.Request(verifier:"dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk", created:Date())
        XCTAssertEqual(request.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
        XCTAssertNotNil(GoogleSignInAttempt.address(challenge:request.challenge))
    }

    @MainActor func testOnlyAnUnauthorizedResponseClosesTheAssociatedGrant() async {
        let person = AccountService.Person(id:UUID(), email:nil, factors:nil)
        var count = 0
        var grant = AccountService.Grant(access_token:"test", expiresAt:Date().addingTimeInterval(120), user:person)
        grant.onUnauthorized = { count += 1 }
        for status in [200, 403, 422, 429, 503] { await grant.checkResponse(status) }
        XCTAssertEqual(count, 0)
        await grant.checkResponse(401)
        XCTAssertEqual(count, 1)
    }
}

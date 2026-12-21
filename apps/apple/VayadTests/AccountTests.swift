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
        XCTAssertThrowsError(try decoder.decode(AccountService.Grant.self, from:Data(grant.utf8)))
        let known = person.replacingOccurrences(of:"true", with:"false")
        XCTAssertEqual(try decoder.decode(AccountService.Person.self, from:Data(known.utf8)).id.uuidString, id)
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

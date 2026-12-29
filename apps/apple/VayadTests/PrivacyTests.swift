import Foundation
import XCTest
@testable import Vayad

final class PrivacyTests: XCTestCase {
    private let service = AccountService(key: "sb_publishable_offline_fixture")
    private let owner = UUID()
    private var grant: AccountService.Grant {
        AccountService.Grant(access_token: "fixture", expiresAt: Date().addingTimeInterval(3600),
                             user: .init(id: owner, email: nil, factors: nil))
    }

    func testDeletionUsesExistingIdentityAndNoAccountCreation() throws {
        let request = try service.otpRequest(email: "test@example.invalid", existingOnly: true)
        let body = try XCTUnwrap(JSONSerialization.jsonObject(with: XCTUnwrap(request.httpBody)) as? [String: Any])
        XCTAssertEqual(body["create_user"] as? Bool, false)
        XCTAssertEqual(request.url?.path, "/auth/v1/otp")
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
    }

    func testRequestScopeAndBodyAreFixed() throws {
        XCTAssertThrowsError(try service.privacyRequest(.submit(.deletion), grant: grant))
        let request = try service.privacyRequest(.submit(.access), grant: grant)
        XCTAssertEqual(request.url?.host, "zeuvupohuhhmlwhcomnb.supabase.co")
        XCTAssertEqual(request.url?.path, "/rest/v1/privacy_requests")
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Authorization"), "Bearer fixture")
        XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: XCTUnwrap(request.httpBody)),
                       ["kind": "access"])
        let history = try service.privacyRequest(.history(deletionOnly: true), grant: grant)
        XCTAssertTrue(history.url?.query?.contains("kind=eq.account_deletion") == true)
        XCTAssertTrue(history.url?.query?.contains("requester_id=eq.\(owner.uuidString)") == true)
    }

    func testCancellationMatchesOnlyAnOwnReceivedRequest() throws {
        let id = UUID()
        let request = try service.privacyRequest(.cancel(id), grant: grant)
        XCTAssertEqual(request.httpMethod, "PATCH")
        let query = try XCTUnwrap(request.url?.query)
        XCTAssertTrue(query.contains("id=eq.\(id.uuidString)"))
        XCTAssertTrue(query.contains("status=eq.received"))
        XCTAssertTrue(query.contains("requester_id=eq.\(owner.uuidString)"))
        XCTAssertThrowsError(try PrivacyRecord.validate(Data("[]".utf8), for: .cancel(id), owner: owner))
        let json = """
        [{"id":"\(id)","requester_id":"\(owner)","kind":"account_deletion",
          "status":"cancelled","created_at":"2026-12-10T14:00:00.158Z"}]
        """
        let data = Data(json.utf8)
        XCTAssertNoThrow(try PrivacyRecord.validate(data, for: .cancel(id), owner: owner))
        XCTAssertThrowsError(try PrivacyRecord.validate(data, for: .cancel(UUID()), owner: owner))
        XCTAssertThrowsError(try PrivacyRecord.validate(data, for: .cancel(id), owner: UUID()))
        XCTAssertThrowsError(try PrivacyRecord.validate(data, for: .submit(.deletion), owner: owner))
    }

    func testAppleConfirmationCarriesOnlyTheRequestAndCode() throws {
        let id = UUID()
        let body = try AccountService.appleDeletionBody(request: id, code: Data("c0de.value".utf8))
        XCTAssertEqual(try JSONDecoder().decode([String: String].self, from: body),
                       ["request_id": id.uuidString.lowercased(), "code": "c0de.value"])
        for bad in [nil, Data(), Data([0xff]), Data(repeating: 97, count: 2_049)] as [Data?] {
            XCTAssertThrowsError(try AccountService.appleDeletionBody(request: id, code: bad))
        }
    }

    func testAppleIsOfferedOnlyToAccountsThatUseIt() throws {
        func person(_ metadata: String) throws -> AccountService.Person {
            try JSONDecoder().decode(AccountService.Person.self, from: Data("{\"id\":\"\(owner)\"\(metadata)}".utf8))
        }
        XCTAssertTrue(try person(#","app_metadata":{"provider":"email","providers":["email","apple"]}"#).usesApple)
        XCTAssertTrue(try person(#","app_metadata":{"provider":"apple"}"#).usesApple)
        XCTAssertFalse(try person(#","app_metadata":{"providers":["email"]}"#).usesApple)
        XCTAssertFalse(try person(#","app_metadata":{}"#).usesApple)
        XCTAssertFalse(try person("").usesApple)
    }
}

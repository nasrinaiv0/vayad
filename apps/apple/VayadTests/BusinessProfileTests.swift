import XCTest
@testable import Vayad

final class BusinessProfileTests: XCTestCase {
    private let owner = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: owner, email: nil, factors: nil))
    }
    private static let saved = """
        {"use":"business","name":"River Lane Studio","category":"creative","bankName":"BPI","accountNumber":"1234 5678",
         "policies":"Pay within 14 days.","logo":"data:image/png;base64,AAAA","brandColours":["#0B4F6C","red"],"design":null,
         "paymentMethods":[{"name":"Card","details":"","code":"https://pay.example.com/luna"},{"name":"Bad","details":"","code":"http://x"}],
         "invoiceSeries":{"next":42,"rate":0.075,"prefix":["RL"],"on":true,"note":null}}
        """

    private func profile(_ json: String = saved) throws -> BusinessProfile { try JSONDecoder().decode(BusinessProfile.self, from: Data(json.utf8)) }

    func testWhatIsSavedIsReadWithinItsLimits() throws {
        let saved = try profile()
        XCTAssertEqual(saved.name, "River Lane Studio")
        XCTAssertEqual(saved.category, .creative)
        XCTAssertEqual(saved.brandColours, ["#0B4F6C"])
        XCTAssertEqual(saved.paymentMethods.map(\.name), ["Card"])
        XCTAssertEqual(saved.logo, "", "Not a picture")
        XCTAssertEqual(saved[.website], "")
        XCTAssertThrowsError(try profile(#"{"name":"River Lane Studio"}"#))
        XCTAssertThrowsError(try profile("[]"))
    }

    func testHowClientsPayDependsOnThePlan() throws {
        let saved = try profile()
        XCTAssertEqual(saved.paymentText(premium: true), "Card\nhttps://pay.example.com/luna")
        XCTAssertEqual(saved.paymentText(premium: false), "Bank: BPI\nAccount no.: 1234 5678")
    }

    func testTextsAreCutTheWayTheWebAppCounts() {
        var profile = BusinessProfile(use: .personal)
        XCTAssertEqual(profile.category, .personal)
        profile.name = String(repeating: "a", count: 79) + "\u{1F98A}"
        XCTAssertEqual(profile.name.utf16.count, 79)
        profile.name = "é" + String(repeating: "a", count: 100)
        XCTAssertEqual(profile.name.utf16.count, 80)
    }

    func testANewDesignDropsThePictureOfTheOldOne() throws {
        var profile = BusinessProfile(use: .business)
        profile.design = try PremiumCollection.bundled()[0]
        profile.background = "data:image/webp;base64," + Data("RIFF0000WEBPVP8 ".utf8).base64EncodedString()
        XCTAssertFalse(profile.background.isEmpty)
        profile.design = try PremiumCollection.bundled()[1]
        XCTAssertEqual(profile.background, "")
        XCTAssertEqual(profile.design?.name, "Emerald Atelier")
    }

    func testAChangeKeepsWhatThisAppDoesNotKnow() async throws {
        let service = ServiceStub.service { seen in
            seen.request.httpMethod == "GET" ? .init(body: #"[{"profile":\#(Self.saved)}]"#) : .init(status: 201, type: "")
        }
        let changed = try await service.changeProfile(grant) { $0.policies = "Pay within 7 days." }
        XCTAssertEqual(changed.policies, "Pay within 7 days.")
        XCTAssertEqual(ServiceStub.requests.first?.request.url?.query, "select=profile&owner_id=eq.\(owner.uuidString.lowercased())&limit=1")

        let sent = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(sent.request.httpMethod, "POST")
        XCTAssertEqual(sent.request.url?.absoluteString.hasSuffix("/rest/v1/business_profiles?on_conflict=owner_id"), true)
        XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Prefer"), "resolution=merge-duplicates,return=minimal")
        XCTAssertEqual(sent.json?["owner_id"] as? String, owner.uuidString.lowercased())
        XCTAssertNotNil(sent.json?["updated_at"] as? String)

        struct Row: Decodable { let profile: [String: JSONValue] }
        var expected = try JSONDecoder().decode([String: JSONValue].self, from: Data(Self.saved.utf8))
        expected["policies"] = .text("Pay within 7 days.")
        XCTAssertEqual(try JSONDecoder().decode(Row.self, from: sent.body).profile, expected)
    }

    func testAProfileThatCannotBeReadIsNotReplaced() async {
        let service = ServiceStub.service { _ in .init(body: #"[{"profile":{"name":"River Lane Studio"}}]"#) }
        do {
            try await service.changeProfile(grant) { $0.name = "Harbor Café" }
            XCTFail("The old record would be lost")
        } catch { XCTAssertEqual(error as? APIError, .decoding) }
        XCTAssertEqual(ServiceStub.requests.count, 1)
    }
}

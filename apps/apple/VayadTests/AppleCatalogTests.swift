import Foundation
import XCTest
@testable import Vayad

final class AppleCatalogTests: XCTestCase {
    private static let token = UUID(uuidString: "3bf00572-7e65-4dea-95ce-ee09a75c9bb0")!

    private func catalog(_ mode: String, permission: Bool? = nil, store: String = "apple",
                         annual: String = "year") throws -> AppleCatalog {
        var reply: [String: Any] = ["mode": mode, "store": store, "account": Self.token.uuidString,
                                    "monthly": "month", "annual": annual, "group": "42"]
        reply["purchasable"] = permission
        return try JSONDecoder().decode(AppleCatalog.self, from: JSONSerialization.data(withJSONObject: reply))
    }

    func testOnlyMatchingVerifiedInstallationsCanUseAStoreCatalog() throws {
        let test = try catalog("test")
        XCTAssertEqual(test.plans(for: .test)?.purchasable, true)
        XCTAssertNil(test.plans(for: .live))
        XCTAssertNil(test.plans(for: nil))
        let live = try catalog("live", permission: true)
        XCTAssertEqual(live.plans(for: .live)?.account, Self.token)
        XCTAssertEqual(live.plans(for: .live)?.purchasable, true)
        XCTAssertNil(live.plans(for: .test))
        XCTAssertNil(live.plans(for: nil))
        XCTAssertNil(try catalog("live").plans(for: .live), "A missing sales decision must fail closed")
        XCTAssertEqual(try catalog("live", permission: false).plans(for: .live)?.purchasable, false)
        XCTAssertNil(try catalog("off", permission: true).plans(for: .live))
        XCTAssertNil(try catalog("other", permission: true).plans(for: .live))
        XCTAssertNil(try catalog("live", permission: true, store: "play").plans(for: .live))
        XCTAssertNil(try catalog("live", permission: true, annual: "month").plans(for: .live))
        for invalid in ["", " ", "invalid/plan", String(repeating: "p", count: 101)] {
            XCTAssertNil(try catalog("live", permission: true, annual: invalid).plans(for: .live))
        }
        let off = try JSONDecoder().decode(AppleCatalog.self, from: Data(#"{"mode":"off"}"#.utf8))
        XCTAssertNil(off.plans(for: .live))
    }

    func testOnlyTheBoundOrderCanMakeTheModeSpecificLookup() throws {
        let plans = try XCTUnwrap(catalog("live", permission: false).plans(for: .live))
        func order(_ mode: AppleStoreMode, account: UUID? = Self.token, product: String = "year",
                   group: String = "42") -> AppleOrder {
            AppleOrder(account: account, product: product, original: "321", transaction: "654", group: group, mode: mode) {}
        }
        let expected = ["store": "apple", "original_id": "321", "transaction_id": "654"]
        XCTAssertEqual(plans.lookup(order(.live)), expected.merging(["mode": "live"]) { _, new in new })
        for wrong in [order(.live, account: nil), order(.live, account: UUID()), order(.test),
                      order(.live, product: "other"), order(.live, group: "22")] {
            XCTAssertNil(plans.lookup(wrong))
        }
        let sandbox = try XCTUnwrap(catalog("test").plans(for: .test))
        XCTAssertEqual(sandbox.lookup(order(.test)), expected)
        XCTAssertNil(sandbox.lookup(order(.live)))
    }

    func testOrderGoesToTheAuthenticatedAPIWithoutStoreCredentialsOrLocation() async throws {
        let service = ServiceStub.service { request in
            XCTAssertEqual(request.request.httpMethod, "POST")
            XCTAssertEqual(request.token, "Bearer fixture")
            switch request.request.url?.path {
            case "/api/v1/store/catalog":
                XCTAssertEqual(request.json as? [String: String], ["store": "apple"])
                return .init(body: """
                {"store":"apple","mode":"live","purchasable":false,"account":"\(Self.token)","monthly":"month","annual":"year","group":"42"}
                """)
            case "/api/v1/store/verify":
                XCTAssertEqual(request.json as? [String: String], ["store": "apple", "original_id": "321", "transaction_id": "654", "mode": "live"])
                return .init(body: """
                {"mode":"live","plan":"annual","active":true,"state":"ACTIVE","expires_at":"2028-01-01T00:00:00Z"}
                """)
            default: throw URLError(.unsupportedURL)
            }
        }
        let grant = AccountService.Grant(access_token: "fixture", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: UUID(), email: nil, factors: nil))
        let result = try await service.appleCatalog(grant)
        let plans = try XCTUnwrap(result.plans(for: .live))
        let order = AppleOrder(account: Self.token, product: "year", original: "321", transaction: "654", group: "42", mode: .live) {}
        let receipt = try await service.verifyApple(order, plans: plans, grant: grant)
        XCTAssertEqual(receipt.mode, .live)
        XCTAssertEqual(receipt.plan, .annual)
        XCTAssertTrue(receipt.active)
    }
}

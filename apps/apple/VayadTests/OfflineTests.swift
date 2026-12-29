import Foundation
import XCTest
@testable import Vayad

final class OfflineTests: XCTestCase {
    func testReviewDocumentsArePresentInAppBundle() throws {
        let pages = try XCTUnwrap(ReaderPage.bundled)
        // Policies are individually versioned, including when only the billing terms change.
        let versions = [
            "privacy-policy": "2026-12-29.1", "terms-of-service": "2026-12-29.1",
            "retention": "2026-12-28.1", "delete-account": "2026-12-29.1"
        ]
        for key in Array(versions.keys) + ["support"] {
            let page = try XCTUnwrap(pages[key])
            XCTAssertFalse(page.sections.isEmpty)
            if let version = versions[key] {
                XCTAssertEqual(page.version, version, key)
            }
            if !["support", "delete-account"].contains(key) {
                let body = page.sections.map(\.body).joined()
                XCTAssertEqual(page.status, "published")
                XCTAssertTrue(body.contains("Nasrin Abubakar"))
                XCTAssertTrue(body.contains("dpo@nasrinai.com"))
                XCTAssertFalse(body.contains("Postal contact"))
                XCTAssertTrue(body.contains("support@nasrinai.com"))
            }
        }
    }

    func testEveryCalculationCurrencyIsInTheBundle() throws {
        let catalog = LocalCurrency.available
        XCTAssertEqual(catalog.count, 165)
        XCTAssertEqual(Set(catalog.map(\.code)).count, catalog.count)
        XCTAssertNil(catalog.first(where: { $0.code == "XXX" }))
        let digits = Dictionary(uniqueKeysWithValues: catalog.map { ($0.code, $0.digits) })
        XCTAssertEqual(digits["JPY"], 0)
        XCTAssertEqual(digits["PHP"], 2)
        XCTAssertEqual(digits["KWD"], 3)
    }

    @MainActor func testNoDraftBeforeSignInOrDuringDeletion() {
        let account = NativeAccount()
        XCTAssertNil(account.draft)
        XCTAssertNil(account.grant)
        account.startDeletion()
        XCTAssertTrue(account.deletionOnly)
        XCTAssertNil(account.draft)
        XCTAssertNil(account.grant)
        account.logout()
        XCTAssertFalse(account.deletionOnly)
        XCTAssertNil(account.draft)
        XCTAssertNil(account.grant)
        XCTAssertTrue(account.contacts.isEmpty)
    }
}

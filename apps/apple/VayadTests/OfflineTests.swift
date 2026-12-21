import Foundation
import XCTest
@testable import Vayad

final class OfflineTests: XCTestCase {
    func testReviewDocumentsArePresentInAppBundle() throws {
        let pages = try XCTUnwrap(ReaderPage.bundled)
        for key in ["privacy-policy", "terms-of-service", "retention", "support", "delete-account"] {
            let page = try XCTUnwrap(pages[key])
            XCTAssertFalse(page.sections.isEmpty)
            if !["support", "delete-account"].contains(key) {
                let body = page.sections.map(\.body).joined()
                XCTAssertEqual(page.status, "review-draft")
                XCTAssertEqual(page.version, pages["privacy-policy"]?.version)
                XCTAssertTrue(body.contains("Nasrin Abubakar"))
                XCTAssertTrue(body.contains("dpo@nasrinai.com"))
                XCTAssertTrue(body.contains("142 Pag-asa Village"))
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

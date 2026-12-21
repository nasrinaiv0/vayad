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
        for currency in catalog {
            let digits = currency.digits
            let unit = digits == 0 ? "1" : "0." + String(repeating: "0", count: digits - 1) + "1"
            let line = GuestLine(item: "Half", quantity: "0.5", rate: unit)
            let estimate = try XCTUnwrap(GuestEstimate(lines: [line, line], digits: digits))
            XCTAssertEqual(estimate.total, (Decimal(string: unit) ?? 0) * 2, currency.code)
        }
    }

    func testLocalTaxAndDiscountAreRoundedPerLine() throws {
        let line = GuestLine(item: "Design", quantity: "2.5", rate: "3.33",
                             discount: "10", tax: "12", inclusive: true)
        let result = try XCTUnwrap(GuestEstimate(lines: [line], digits: 2))
        XCTAssertEqual(result.subtotal, Decimal(string: "8.33"))
        XCTAssertEqual(result.discount, Decimal(string: "0.83"))
        XCTAssertEqual(result.tax, Decimal(string: "0.80"))
        XCTAssertEqual(result.total, Decimal(string: "7.50"))
        var fixed = line
        fixed.fixedDiscount = true
        fixed.discount = "0.02"
        fixed.inclusive = false
        XCTAssertEqual(GuestEstimate(lines: [fixed], digits: 2)?.total, Decimal(string: "9.31"))
    }

    func testUnsuitableInputsHaveNoEstimate() {
        for bad in ["1.1", "1000000000", "1e6", "12\n", "-1", "1.0001", "0.5x", "3,000"] {
            XCTAssertNil(GuestEstimate(lines: [GuestLine(item: "Rate", rate: bad)], digits: 0), bad)
        }
        XCTAssertNil(GuestEstimate(lines: [GuestLine(item: " ", rate: "1")], digits: 2))
        XCTAssertNil(GuestEstimate(lines: [GuestLine(item: "A", quantity: "0", rate: "3")], digits: 2))
        XCTAssertNil(GuestEstimate(lines: [GuestLine(item: "A", rate: "1", discount: "110")], digits: 2))
        XCTAssertNil(GuestEstimate(lines: [GuestLine(item: "A", quantity: "999999", rate: "999999999")], digits: 2))
        XCTAssertNil(GuestEstimate(lines: [], digits: 2))
    }
}

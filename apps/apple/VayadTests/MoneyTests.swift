import XCTest
@testable import Vayad

final class MoneyTests: XCTestCase {
    func testMinorUnitsConvertExactly() {
        XCTAssertEqual(Money.decimal(minor: 1_209_603, currency: "PHP"), Decimal(string: "12096.03"))
        XCTAssertEqual(Money.decimal(minor: 1_099, currency: "JPY"), Decimal(1_099))
        XCTAssertEqual(Money.decimal(minor: -250, currency: "USD"), Decimal(string: "-2.5"))
    }

    func testFormattingKeepsCentsAndGrouping() {
        XCTAssertTrue(Money.format(minor: 1_500_000, currency: "PHP").contains("15,000.00"))
        XCTAssertTrue(Money.format(minor: 1_500_000, currency: "PHP").contains("₱"))
        XCTAssertFalse(Money.format(minor: 1_099, currency: "JPY").contains("."))
        XCTAssertTrue(Money.format(string: "12096.03", currency: "PHP").contains("12,096.03"))
    }

    func testOnlyStrictDecimalStringsAreAccepted() {
        XCTAssertNotNil(Money.decimal(string: "0.30"))
        for bad in ["1e3", "0.001", "NaN", "", "12,000.00", " 1"] {
            XCTAssertNil(Money.decimal(string: bad), bad)
        }
    }

    func testPercentAndDates() {
        XCTAssertTrue(Money.percent(basisPoints: 1_840).hasPrefix("+"))
        XCTAssertEqual(Dates.long("2027-01-20"), "Jan 20, 2027")
        XCTAssertEqual(Dates.short("2026-11-26"), "Nov 26")
    }

    func testCalendarDaysDoNotShiftWestOfUTC() {
        let original = NSTimeZone.default
        defer { NSTimeZone.default = original }
        for zone in ["America/Los_Angeles", "Pacific/Pago_Pago", "Asia/Manila", "Pacific/Kiritimati"] {
            NSTimeZone.default = TimeZone(identifier: zone)!
            XCTAssertEqual(Dates.short("2027-01-20"), "Jan 20", zone)
            XCTAssertEqual(Dates.long("2027-01-20"), "Jan 20, 2027", zone)
        }
    }
}

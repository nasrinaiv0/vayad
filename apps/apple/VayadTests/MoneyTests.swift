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
        for bad in ["1e3", "0.001", "NaN", "", "12,000.00", " 1", "1٢3", "１２.３４", "1\n", "4\r\n", "1\u{2028}"] {
            XCTAssertNil(Money.decimal(string: bad), bad)
        }
    }

    func testTypedDecimalsFollowTheDeviceAndNeverGuess() {
        let english = Locale(identifier:"en_US"), french = Locale(identifier:"fr_FR"), arabic = Locale(identifier:"ar_EG")
        for (typed, locale, plain) in [("12.5", english, "12.5"), ("12,5", french, "12.5"), ("١٢٫٥", arabic, "12.5"),
                                       ("12٫5", arabic, "12.5"), ("0,125", french, "0.125"), ("7", french, "7"), ("", french, "")] {
            XCTAssertEqual(Money.entry(typed, locale:locale), plain, typed)
        }
        // Grouping, another region's separator and mixed separators must never become a valid amount.
        for (typed, locale) in [("1,234", english), ("1,234.50", english), ("1.234", french), ("1.234,50", french),
                                ("1 234,50", french), ("1\u{202F}234,50", french), ("1٬234٫5", arabic), ("12.5", arabic),
                                ("12,5", arabic), ("1,2,3", french), ("1e3", english), ("-", french), ("5,", french)] {
            XCTAssertNil(Money.decimal(string:Money.entry(typed, locale:locale), digits:4), typed)
        }
        // Too many decimals reach the service unchanged. The app never rounds them away.
        XCTAssertEqual(Money.entry("1,23456", locale:french), "1.23456")
        XCTAssertNil(Money.decimal(string:Money.entry("1,23456", locale:french), digits:4))
    }

    func testStoredDecimalsShowTheDeviceSeparatorAndReadBackTheSame() {
        for id in ["en_US", "fr_FR", "de_DE", "ar_EG"] {
            let locale = Locale(identifier:id)
            for value in ["0.00", "1234.5", "7", ""] {
                XCTAssertEqual(Money.entry(Money.shown(value, locale:locale), locale:locale), value, id)
            }
        }
        let philippines = Locale(identifier:"en_PH")
        XCTAssertEqual(["1500", "1500.50", "0.25", "3", "1234567.1000"].map { Money.grouped($0, locale:philippines) },
                       ["1,500", "1,500.50", "0.25", "3", "1,234,567.1000"])
        XCTAssertEqual(Money.grouped("1500.5", locale:Locale(identifier:"de_DE")), "1.500,5")
        XCTAssertEqual(Money.grouped("", locale:philippines), "")
        XCTAssertEqual(Money.shown("0.00", locale:Locale(identifier:"fr_FR")), "0,00")
        XCTAssertEqual(Money.shown(Money.entry("1.234", locale:Locale(identifier:"de_DE")), locale:Locale(identifier:"de_DE")), "1.234")
    }

    func testCatalogPrecisionForCalculationCurrencies() {
        XCTAssertEqual(Money.minorDigits.count, 165)
        XCTAssertNil(Money.minorDigits["XXX"])
        XCTAssertEqual(Money.decimal(minor: 1, currency: "KWD"), Decimal(string: "0.001"))
        XCTAssertEqual(Money.decimal(minor: 1, currency: "CLF"), Decimal(string: "0.0001"))
        XCTAssertTrue(Money.format(string: "1234.567", currency: "KWD").contains("1,234.567"))
        XCTAssertTrue(Money.format(string: "1234.5678", currency: "CLF").contains("1,234.5678"))
    }

    func testOnlyMatchingProvisionalResponsesCanEnterReview() {
        for currency in LocalCurrency.available {
            let suffix = currency.digits > 0 ? "." + String(repeating:"0", count:currency.digits) : ""
            let line = LineTotal(gross:"10"+suffix, discount:"1"+suffix, net:"9"+suffix, tax:"2"+suffix, total:"11"+suffix)
            func response(_ total: String, kind: String = "provisional", rows: [LineTotal]? = nil) -> InvoiceTotals {
                InvoiceTotals(currency:currency.code, lines:rows ?? [line], subtotal:"10"+suffix,
                    discountTotal:"1"+suffix, taxableTotal:"9"+suffix, taxTotal:"2"+suffix, total:total, kind:kind)
            }
            let valid = response("11"+suffix)
            XCTAssertTrue(valid.matches(currency:currency.code, lineCount:1), currency.code)
            XCTAssertFalse(valid.matches(currency:"XXX", lineCount:1))
            XCTAssertFalse(valid.matches(currency:currency.code, lineCount:2))
            XCTAssertFalse(response("11"+suffix,kind:"issued").matches(currency:currency.code, lineCount:1))
            for bad in ["10"+suffix, "11"+suffix+"\n", "1٢3", "011"+suffix, "11"+suffix+"0", "-11"+suffix] {
                XCTAssertFalse(response(bad).matches(currency:currency.code, lineCount:1))
            }
            let wrong = LineTotal(gross:line.gross,discount:line.discount,net:line.net,tax:line.tax,total:"12"+suffix)
            XCTAssertFalse(response("11"+suffix,rows:[wrong]).matches(currency:currency.code, lineCount:1))
        }
    }

    func testPricesNeverLoseSignificantDigitsOnCurrencyChange() {
        XCTAssertEqual(Money.zero(currency:"JPY"), "0")
        XCTAssertEqual(Money.zero(currency:"CLF"), "0.0000")
        XCTAssertEqual(Money.price("0.00", currency:"KWD"), "0.000")
        XCTAssertEqual(Money.price("24.5000", currency:"PHP"), "24.50")
        XCTAssertEqual(Money.price("24.000", currency:"JPY"), "24")
        XCTAssertEqual(Money.price("24.1234", currency:"KWD"), "24.1234")
        XCTAssertEqual(Money.price("24.9", currency:"JPY"), "24.9")
        XCTAssertEqual(Money.price("1٢3", currency:"USD"), "1٢3")
    }

    func testSharedLineShowsActualAdjustments() {
        let line = LineTotal(gross:"100.00", discount:"10.00", net:"90.00", tax:"10.80", total:"100.80")
        XCTAssertEqual(line.estimateDetail(currency:"PHP"), "Discount PHP 10.00 · Tax PHP 10.80 · Line total PHP 100.80")
        let unadjusted = LineTotal(gross:"72", discount:"0", net:"72", tax:"0", total:"72")
        XCTAssertEqual(unadjusted.estimateDetail(currency:"JPY"), "Tax JPY 0 · Line total JPY 72")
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

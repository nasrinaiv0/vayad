import XCTest
@testable import Vayad

final class PaymentMethodTests: XCTestCase {
    func testPaymentCodesFollowTheSharedCases() throws {
        for item in try InvoiceCases.shared().pay_codes {
            XCTAssertEqual(PayCode.accepted(item.code), item.ok ? item.stored ?? item.code : nil, item.why)
        }
    }

    func testTheCodeOnAnInvoiceFollowsTheSharedCases() throws {
        for item in try InvoiceCases.shared().scan_targets {
            let target = ScanTarget(payment: item.payment, website: item.website)
            XCTAssertEqual(target?.code, item.code, item.payment + item.website)
            XCTAssertEqual(target?.label, item.label)
        }
    }

    func testMethodsAsTextFollowTheSharedCases() throws {
        for item in try InvoiceCases.shared().method_texts {
            let methods = item.methods.map { PaymentMethod(name: $0.name, details: $0.details, code: $0.code) }
            XCTAssertTrue(methods.allSatisfy(\.isValid))
            XCTAssertEqual(PaymentMethod.text(methods), item.text)
        }
    }

    func testAMerchantCodeSaysWhoseItIs() throws {
        let codes = try InvoiceCases.shared().pay_codes.map(\.code)
        XCTAssertEqual(PayCode.read(codes[1]).name, "LUNA CO")
        XCTAssertEqual(PayCode.read(codes[1]).amount, "1500.00")
        XCTAssertEqual(PayCode.read(codes[0]).amount, "")
        XCTAssertEqual(PayCode.read("https://pay.example.com/luna").name, "")
    }

    func testAMethodTheServiceWouldRefuseIsNotValid() {
        XCTAssertTrue(PaymentMethod(name: "GCash", details: "Luna & Co.\n0917 555 0142").isValid)
        for method in [PaymentMethod(name: ""), PaymentMethod(name: String(repeating: "a", count: 41)), PaymentMethod(name: "G\nCash"),
                       PaymentMethod(name: "BPI", details: String(repeating: "a", count: 161)), PaymentMethod(name: "BPI", details: "a\u{1}"),
                       PaymentMethod(name: "Card", code: "http://pay.example.com/luna")] {
            XCTAssertFalse(method.isValid, method.name)
        }
    }

    func testAPastedLinkWorksWithOrWithoutItsStart() {
        for text in ["https://pay.example.com/luna", " HTTPS://pay.example.com/luna ", "pay.example.com/luna"] {
            XCTAssertEqual(PayCode.link(text), "https://pay.example.com/luna", text)
        }
        for text in ["", "http://pay.example.com", "javascript:alert(1)", "mailto:luna@example.com", "luna"] { XCTAssertNil(PayCode.link(text), text) }
    }

    func testARefusedCodeSaysWhy() {
        XCTAssertEqual(PayCode.whyNot("HTTP://pay.example.com"), "This code opens a link that isn't secure. Use one that starts with https://")
        XCTAssertEqual(PayCode.whyNot("00020101021163040000"), "This payment code is damaged. Save it again from your bank or wallet.")
        XCTAssertEqual(PayCode.whyNot("WIFI:S:home;;"), "This isn't a payment code. Use the one your bank or wallet shows for receiving money.")
    }

    func testACodeSaysWhoItPaysAndHowMuch() throws {
        let merchant = try InvoiceCases.shared().pay_codes[1].code
        XCTAssertEqual(PayCode.about(merchant).opens, "Pays LUNA CO")
        XCTAssertEqual(PayCode.about(merchant).amount, "1500.00")
        XCTAssertEqual(PayCode.about("https://pay.example.com/luna/").opens, "Opens pay.example.com/luna")
        let upi = PayCode.about("upi://pay?pa=luna@bank&pn=Luna+%26%20Co&am=99.50")
        XCTAssertEqual(upi.opens, "Pays Luna & Co")
        XCTAssertEqual(upi.amount, "99.50")
        XCTAssertEqual(PayCode.about("upi://pay?pa=luna@bank").opens, "Pays luna@bank")
        XCTAssertEqual(PayCode.about("upi://pay?x").opens, "Pays your UPI ID")
        let transfer = PayCode.about("BCD\r\n002\r\n1\r\nSCT\r\n\r\nLuna Co\r\nDE00\r\nEUR12.50")
        XCTAssertEqual(transfer.opens, "Pays Luna Co")
        XCTAssertEqual(transfer.amount, "EUR12.50")
        XCTAssertEqual(PayCode.about("BCD\n002\n1").opens, "Payment code")
    }

    func testTheNamesPeopleInACountryKnowComeFirst() {
        XCTAssertEqual(PaymentPreset.offered(in: "PH").map(\.name), ["GCash", "Maya", "QR Ph", "Bank transfer", "PayPal", "Wise"])
        XCTAssertEqual(PaymentPreset.offered(in: nil).map(\.name), ["Bank transfer", "PayPal", "Wise"])
        XCTAssertEqual(PaymentPreset.hint(for: " gcash "), "Account name and mobile number")
        XCTAssertEqual(PaymentPreset.hint(for: "Luna Pay"), "Account name, number or email")
        XCTAssertTrue(PaymentPreset.offered(in: "PH").allSatisfy { PaymentMethod(name: $0.name).isValid })
    }

    func testBankDetailsAreOfferedAsAMethodUntilTheyAreOne() throws {
        var profile = BusinessProfile(use: .business)
        XCTAssertNil(PaymentMethod(bankOf: profile))
        profile[.bankName] = "Harbor Bank"
        profile[.accountNumber] = "0012 3456"
        let bank = try XCTUnwrap(PaymentMethod(bankOf: profile))
        XCTAssertEqual(bank, PaymentMethod(name: "Bank transfer", details: "Harbor Bank\n0012 3456"))
        profile.paymentMethods = [PaymentMethod(name: "Harbor", details: "Account 0012 3456")]
        XCTAssertNil(PaymentMethod(bankOf: profile), "The number is in a method already")
        profile.paymentMethods = ["One", "Two", "Three"].map { PaymentMethod(name: $0, details: "x") }
        XCTAssertNil(PaymentMethod(bankOf: profile), "There is no room")
    }
}

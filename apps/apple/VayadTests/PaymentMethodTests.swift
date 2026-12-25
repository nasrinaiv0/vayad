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
}

import XCTest
@testable import Vayad

/// Decodes the fictional demo workspace produced by the Python engine (services/api/demo.py),
/// guarding the Swift models against contract drift.
final class DecodingTests: XCTestCase {
    private func fixture() throws -> DemoWorkspace {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "workspace", withExtension: "json"))
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return try decoder.decode(DemoWorkspace.self, from: Data(contentsOf: url))
    }

    func testWorkspaceDecodesAndIsLabelledFictional() throws {
        let data = try fixture()
        XCTAssertEqual(data.label, "Fictional sample data")
        XCTAssertFalse(data.invoices.isEmpty)
        XCTAssertFalse(data.clients.isEmpty)
    }

    func testLedgerInvariantHolds() throws {
        let totals = try XCTUnwrap(try fixture().totals.first)
        XCTAssertEqual(totals.invoicedMinor, totals.collectedMinor + totals.outstandingMinor)
        XCTAssertLessThanOrEqual(totals.overdueMinor, totals.outstandingMinor)
    }

    func testEveryInvoiceHasAKnownStatusAndExactAmounts() throws {
        for invoice in try fixture().invoices {
            XCTAssertNotNil(Money.decimal(string: invoice.subtotal), invoice.number)
            guard invoice.lifecycle == "issued" else { continue }
            XCTAssertEqual(invoice.totalMinor, invoice.paidMinor + invoice.outstandingMinor, invoice.number)
        }
    }

    func testReleaseAPIOriginNeverFallsBackToCleartext() {
        for configured in [nil, "http://127.0.0.1:8765", "https://user@staging.example",
                           "https://staging.example/api", "https://staging.example?preview=true"] {
            XCTAssertEqual(APIClient.resolvedOrigin(configured, allowLoopback: false).absoluteString,
                           "https://vayad.nasrinai.com")
        }
        XCTAssertEqual(APIClient.resolvedOrigin("https://staging.example", allowLoopback: false).host,
                       "staging.example")
    }

    func testDebugAPIAcceptsOnlyLocalCleartext() {
        XCTAssertEqual(APIClient.resolvedOrigin("http://127.0.0.1:9123", allowLoopback: true).port, 9123)
        XCTAssertEqual(APIClient.resolvedOrigin("http://staging.example", allowLoopback: true).host, "127.0.0.1")
    }
}

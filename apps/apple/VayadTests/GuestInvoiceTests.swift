import XCTest
@testable import Vayad

final class GuestInvoiceTests: XCTestCase {
    private var form: GuestInvoice {
        var form = GuestInvoice()
        form.sender = "Sender"
        form.client = "Client"
        form.currency = "PHP"
        form.number = "G-1"
        form.issue_date = "2028-02-28"
        form.payment_terms_days = 7
        form.items = [.init(description: "Paper", quantity: "2", unit_price: "125.50")]
        return form
    }

    func testBlankOrInvalidDetailsStayOnDevice() {
        XCTAssertFalse(GuestInvoice().ready)
        var input = form
        XCTAssertTrue(input.ready)
        input.items[0].unit_price = "12.345"
        XCTAssertFalse(input.ready)
        input.currency = "KWD"
        XCTAssertTrue(input.ready)
        input.items[0].quantity = "0"
        XCTAssertFalse(input.ready)
        input = form
        input.sender = "  "
        XCTAssertFalse(input.ready)
    }

    func testReviewAndExportArePublicAndBoundToDifferentContracts() async throws {
        let id = UUID()
        let service = ServiceStub.service { request in
            if request.request.url?.path == "/api/v1/guest/review" {
                return .init(body: #"{"due_date":"2028-03-06","totals":{"currency":"PHP","lines":[{"gross":"251.00","discount":"0.00","net":"251.00","tax":"0.00","total":"251.00"}],"subtotal":"251.00","discount_total":"0.00","taxable_total":"251.00","tax_total":"0.00","total":"251.00","kind":"provisional"}}"#)
            }
            return .init(body: "%PDF-1.4\n%%EOF", type: "application/pdf")
        }
        let checked = try await service.reviewGuest(form)
        XCTAssertEqual(checked.totals.total, "251.00")
        let saved = try await service.guestPDF(form, installation: id)
        XCTAssertTrue(saved.starts(with: Data("%PDF-".utf8)))
        let calls = ServiceStub.requests
        XCTAssertEqual(calls.compactMap { $0.request.url?.path }, ["/api/v1/guest/review", "/api/v1/guest/invoice.pdf"])
        for request in calls {
            XCTAssertNil(request.token)
            XCTAssertNil(request.request.value(forHTTPHeaderField: "X-Vayad-Workspace"))
            XCTAssertNil(request.request.url?.query)
            XCTAssertFalse(request.request.httpShouldHandleCookies)
        }
        XCTAssertNil(calls.first?.json?["guest_id"])
        XCTAssertEqual(calls.last?.json?["guest_id"] as? String, id.uuidString)
        let rows = try XCTUnwrap(calls.first?.json?["items"] as? [[String: String]])
        XCTAssertEqual(rows[0], ["description":"Paper", "quantity":"2", "unit_price":"125.50"])
    }

    func testAWebPageOrTruncatedFileCannotUseTheGuestDownload() async throws {
        for body in ["<html>redirect", "%PDF-1.4"] {
            let service = ServiceStub.service { _ in .init(body: body, type: "application/pdf") }
            do {
                _ = try await service.guestPDF(form, installation: UUID())
                XCTFail("Invalid PDF was accepted")
            } catch { XCTAssertTrue(error is APIError) }
        }
    }

    @MainActor func testGuestIdentityIsStableAndSpendingPersistsWithoutPrivateData() throws {
        let suite = "vayad-guest-test." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let id = try GuestAllowance.installation(in: defaults)
        XCTAssertEqual(try GuestAllowance.installation(in: defaults), id)
        GuestAllowance.spend(in: defaults)
        XCTAssertThrowsError(try GuestAllowance.installation(in: defaults))
        XCTAssertEqual(defaults.persistentDomain(forName: suite)?.count, 1)
    }
}

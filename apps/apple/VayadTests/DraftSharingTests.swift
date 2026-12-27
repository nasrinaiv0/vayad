import XCTest
@testable import Vayad

@MainActor final class DraftSharingTests: XCTestCase {
    private let page = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n"

    private func store(_ answer: @escaping @Sendable (ServiceStub.Seen) throws -> ServiceStub.Answer) -> DraftStore {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)), service: ServiceStub.service(answer))
        addTeardownBlock { @MainActor in draft.cancel() }
        return draft
    }

    func testThePDFHoldsWhatIsOnTheDraftAndNothingThePlanLeavesOut() async throws {
        let draft = store { [page] _ in .init(body: page, type: "application/pdf") }
        let design = try XCTUnwrap(PremiumCollection.bundled().first)
        draft.clientName = "Dirk"
        draft.fields.wear(design, background: nil)
        _ = try await draft.service.draftPDF(draft.content, grant: draft.grant)
        var sent = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(sent.request.url?.path, "/api/v1/templates/VAY-001/draft.pdf")
        XCTAssertEqual(sent.request.url?.query, "orientation=portrait")
        XCTAssertEqual(sent.request.value(forHTTPHeaderField: "Accept"), "application/pdf")
        XCTAssertEqual(sent.json?["client_name"] as? String, "Dirk")
        XCTAssertNil((sent.json?["presentation"] as? [String: Any])?["design"], "Free prints the standard page")
        draft.premium = true
        _ = try await draft.service.draftPDF(draft.content, grant: draft.grant)
        sent = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertNotNil((sent.json?["presentation"] as? [String: Any])?["design"])
    }

    func testAnOldDesignKeepsItsPageAndAStrangeOneIsRefused() async throws {
        let draft = store { [page] _ in .init(body: page, type: "application/pdf") }
        draft.premium = true
        draft.fields.look.catalog_template = .init(id: "VAY-010", orientation: .landscape)
        _ = try await draft.service.draftPDF(draft.content, grant: draft.grant)
        let url = try XCTUnwrap(ServiceStub.requests.last?.request.url)
        XCTAssertEqual(url.path, "/api/v1/templates/VAY-010/draft.pdf")
        XCTAssertEqual(url.query, "orientation=landscape")
        draft.fields.look.catalog_template = .init(id: "../personal", orientation: .portrait)
        do {
            _ = try await draft.service.draftPDF(draft.content, grant: draft.grant)
            XCTFail("An address was made from a draft")
        } catch { XCTAssertEqual((error as? APIError)?.status, 422) }
        XCTAssertEqual(ServiceStub.requests.count, 1)
        draft.premium = false
        XCTAssertNil(draft.printed.look.catalog_template, "Free prints the standard page")
    }

    func testTheMessageHoldsWhatThePageShows() async throws {
        let totals = #"{"currency":"PHP","kind":"provisional","subtotal":"1500.00","discount_total":"0.00","taxable_total":"1500.00","tax_total":"0.00","total":"1500.00","lines":[{"gross":"1500.00","discount":"0.00","net":"1500.00","tax":"0.00","total":"1500.00"}]}"#
        let draft = store { _ in .init(body: totals) }
        draft.premium = true
        draft.currency = "PHP"
        draft.clientName = "Dirk"
        draft.senderName = "NasrinAI Software Development"
        draft.lines = [DraftLine(description: "Logo", quantity: "1", unitPrice: "1500.00")]
        draft.fields.number = "INV-0105"
        draft.fields.payment = "Wallet 0900 000 0000"
        for _ in 0..<100 where draft.message == nil { try await Task.sleep(for: .milliseconds(50)) }
        let message = try XCTUnwrap(draft.message)
        XCTAssertEqual([message.label, message.currency, message.total, message.dueDate], ["INV-0105", "PHP", "1500.00", draft.form.due])
        XCTAssertEqual(message.whole("Hi"), "Hi\n\nINV-0105: PHP 1,500.00, due \(Dates.long(draft.form.due))\n\nWallet 0900 000 0000\n\nNasrinAI Software Development")
        XCTAssertNil(draft.remindable, "Reminders follow a saved invoice only")
    }

    func testHalfAPDFIsNoPDF() async {
        for (body, type) in [("%PDF-1.4 cut off", "application/pdf"), (page, "text/html"), ("<html>%%EOF", "application/pdf")] {
            let draft = store { _ in .init(body: body, type: type) }
            do {
                _ = try await draft.service.draftPDF(draft.content, grant: draft.grant)
                XCTFail("Accepted \(body)")
            } catch {}
        }
        XCTAssertNotEqual(APIError.pdfWords(APIError.server(403)), APIError.pdfWords(APIError.offline))
    }

    func testAFileHasAPlainNameAndTheTextHasTheServicesAmounts() async throws {
        let draft = store { _ in
            .init(body: #"{"currency":"PHP","kind":"provisional","subtotal":"100.00","discount_total":"0.00","taxable_total":"100.00","tax_total":"12.00","total":"112.00","lines":[{"gross":"100.00","discount":"0.00","net":"100.00","tax":"12.00","total":"112.00"}]}"#)
        }
        XCTAssertEqual([draft.documentName, draft.documentFile], ["Invoice INV-0001", "invoice-INV-0001"])
        draft.fields.number = "INV/2027:0042"
        XCTAssertEqual([draft.documentName, draft.documentFile], ["Invoice INV/2027:0042", "invoice-INV-2027-0042"])
        draft.fields.title = "Billing statement"
        XCTAssertEqual(draft.documentName, "Billing statement INV/2027:0042")
        XCTAssertNil(draft.invoiceText, "Nothing is said about a total that isn't there")
        draft.currency = "PHP"
        draft.clientName = "Dirk"
        draft.nameSender("NasrinAI Software Development")
        draft.lines = [DraftLine(description: "Booking website", unit: "project", unitPrice: "100.00", taxPercent: "12")]
        for _ in 0..<200 where draft.amounts == nil { try await Task.sleep(for: .milliseconds(10)) }
        draft.form.issued = "2026-12-26"
        draft.termsDays = 14
        draft.fields.payment = "GCash\n0900 000 0001"
        let text = try XCTUnwrap(draft.invoiceText)
        XCTAssertTrue(text.hasPrefix("Billing statement INV/2027:0042\nFrom: NasrinAI Software Development\nBill to: Dirk\n\n"))
        XCTAssertTrue(text.contains("Booking website · 1 project × PHP 100.00 · Tax PHP 12.00 · Line total PHP 112.00\n\nTotal due: "))
        XCTAssertTrue(text.hasSuffix("\nDue date: Jan 9, 2027\n\nGCash\n0900 000 0001"))
    }

    func testATitleTravelsWithTheInvoiceAndIsLeftOutWhenItIsTheUsualOne() throws {
        let draft = store { _ in .init(status: 404, body: "{}") }
        func sent() throws -> String { String(decoding: try JSONEncoder().encode(draft.content), as: UTF8.self) }
        XCTAssertFalse(try sent().contains("document_title"))
        draft.fields.title = "Tax invoice"
        XCTAssertTrue(try sent().contains(#""document_title":"Tax invoice""#))
        XCTAssertEqual(DraftForm(draft.content).fields?.title, "Tax invoice")
        XCTAssertEqual(draft.paper.title, "Tax invoice")
        draft.fields.title = " "
        XCTAssertFalse(try sent().contains("document_title"))
        XCTAssertEqual(draft.documentName, "Invoice INV-0001")
        XCTAssertEqual(InvoiceWords.name(title: nil, number: " "), "Invoice")
    }

    func testAPlanThatEndedOrADraftThatChangedReleasesNothing() async throws {
        let draft = store { _ in .init(status: 404, body: "{}") }
        let permit = draft.exportPermit
        let released = try await permit.release("page") {}
        XCTAssertEqual(released, "page")
        do {
            _ = try await permit.release("page") { throw APIError.server(403) }
            XCTFail("Released without a plan")
        } catch {}
        do {
            _ = try await permit.release("page") { await MainActor.run { draft.clientName = "Dirk" } }
            XCTFail("Released an old page")
        } catch {}
    }
}

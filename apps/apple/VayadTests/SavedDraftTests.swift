import XCTest
@testable import Vayad

final class SavedDraftTests: XCTestCase {
    private let owner = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: owner, email: nil, factors: nil))
    }
    /// A draft as the service sends it back, with a field that this app doesn't know.
    private static let content = """
        {"client_name":"River Lane Studio","payment_terms_days":14,"draft_number":"INV-0042","discount_note":{"by":"owner"},
         "customer":{"name":"River Lane Studio","address":"","email":"","phone":"","tax_id":"","website":""},
         "payment_methods":[{"name":"Card","details":"","code":"https://pay.example.com/luna"}],
         "presentation":{"sender_label":"Luna Studio","tagline":"","design":null},
         "invoice":{"currency":"PHP","issue_date":"2026-12-25","due_date":"2027-01-08","terms":"Net 14","notes":"","items":[
           {"description":"Logo","quantity":"1","unit":"","unit_price":"112.00","discount_percent":"0","tax_percent":"12","tax_inclusive":true}]}}
        """
    private static func answer(total: String = "112.00", next: String = "null") -> String {
        """
        {"status":"complete","next_draft_id":\(next),"snapshot":{"version":1,"content":\(content),"totals":{"currency":"PHP","kind":"provisional",
         "subtotal":"112.00","discount_total":"0.00","taxable_total":"100.00","tax_total":"12.00","total":"\(total)",
         "lines":[{"gross":"112.00","discount":"0.00","net":"100.00","tax":"12.00","total":"112.00"}]}}}
        """
    }

    func testTheDueDateFollowsThePaymentTerms() {
        var draft = DraftContent(client: "Harbor Café", currency: "PHP", items: [], issued: "2026-12-25", days: 30)
        XCTAssertEqual(draft.invoice.due_date, "2027-01-24")
        draft.setDates(issued: "2028-02-28", days: 7)
        XCTAssertEqual(draft.invoice.due_date, "2028-03-06")
        XCTAssertEqual(draft.payment_terms_days, 7)
    }

    func testAnOpenedDraftGoesBackWholeAsTheNextRevision() async throws {
        let id = UUID()
        let service = ServiceStub.service { _ in .init(body: Self.answer()) }
        let found = try await service.openDraft(id, grant: grant)
        let opened = try XCTUnwrap(found)
        XCTAssertEqual(opened.totals.total, "112.00")
        XCTAssertEqual(opened.content.payment_methods?.first?.name, "Card")
        XCTAssertNil(DraftSave(opened.content, after: opened), "Nothing changed")

        var content = opened.content
        content.draft_number = "INV-0043"
        let save = try XCTUnwrap(DraftSave(content, after: opened))
        _ = try await service.save(save, grant: grant)
        let first = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(first.request.url?.path, "/api/v1/personal/drafts/" + save.id.uuidString.lowercased())
        XCTAssertEqual(first.json?["previous_draft_id"] as? String, id.uuidString.lowercased())
        XCTAssertEqual(first.json?["draft_number"] as? String, "INV-0043")
        XCTAssertEqual((first.json?["discount_note"] as? [String: String])?["by"], "owner")

        // After a lost answer the same save goes out again, so the service can recognise it.
        _ = try await service.save(save, grant: grant)
        XCTAssertEqual(ServiceStub.requests.last?.request.url, first.request.url)
        XCTAssertEqual(ServiceStub.requests.last?.json as NSDictionary?, first.json as NSDictionary?)
    }

    func testAnEarlierRevisionStartsANewDraft() async throws {
        let service = ServiceStub.service { _ in .init(body: Self.answer(next: "\"\(UUID().uuidString)\"")) }
        let found = try await service.openDraft(UUID(), grant: grant)
        let opened = try XCTUnwrap(found)
        XCTAssertFalse(opened.isLatest)
        var content = opened.content
        content.client_name = "Harbor Café"
        XCTAssertNil(DraftSave(content, after: opened)?.previous)
        XCTAssertNotNil(DraftSave(content))
    }

    func testAnswersThatDoNotAddUpAreRefused() async throws {
        let old = try await ServiceStub.service { _ in .init(body: #"{"status":"legacy"}"#) }.openDraft(UUID(), grant: grant)
        XCTAssertNil(old)
        for body in [Self.answer(total: "113.00"), #"{"status":"complete"}"#, #"{"status":"new"}"#] {
            do {
                _ = try await ServiceStub.service { _ in .init(body: body) }.openDraft(UUID(), grant: grant)
                XCTFail(body)
            } catch { XCTAssertEqual(error as? APIError, .decoding) }
        }
        XCTAssertEqual(APIError.draftWords(APIError.server(409)), "There is a newer version of this invoice. Your changes are still on this device.")
        let paid = "This invoice has recorded payments. Keep its currency, or remove the payments first."
        XCTAssertEqual(APIError.draftWords(APIError.server(422, paid)), paid)
        XCTAssertEqual(APIError.draftWords(APIError.server(422, "Invalid complete draft content")), APIError.draftWords(APIError.server(422)))
        XCTAssertEqual(APIError.draftWords(APIError.offline), APIError.offline.localizedDescription)
    }

    func testTheListSaysWhichDraftsOpenAndWhichAreOld() async throws {
        let ids = (0..<51).map { _ in UUID() }
        let service = ServiceStub.service { seen in
            let query = seen.request.url?.query ?? ""
            if query.hasPrefix("select=draft_id") { return .init(body: "[{\"draft_id\":\"\(ids[0])\"},{\"draft_id\":\"\(ids[1])\"}]") }
            if query.hasPrefix("select=previous_draft_id") { return .init(body: "[{\"previous_draft_id\":\"\(ids[1])\"}]") }
            let rows = ids.map { "{\"id\":\"\($0)\",\"currency\":\"PHP\",\"created_at\":\"2026-12-25T08:00:00Z\",\"items\":[{\"quantity\":\"1\",\"unit_price\":\"5.00\"}],\"archive\":null}" }
            return .init(body: "[" + rows.joined(separator: ",") + "]")
        }
        let page = try await service.savedDrafts(.active, page: 2, grant: grant)
        XCTAssertEqual(page.drafts.count, 50)
        XCTAssertTrue(page.hasMore)
        XCTAssertEqual(page.drafts.prefix(3).map(\.complete), [true, true, false])
        XCTAssertEqual(page.drafts.prefix(3).map(\.earlier), [false, true, false])
        XCTAssertEqual(ServiceStub.requests.first?.request.url?.query?.contains("offset=100"), true)
        XCTAssertFalse(ServiceStub.requests.last?.request.url?.query?.contains(ids[50].uuidString.lowercased()) ?? true)
    }

    func testDeletingAsksTheServiceOnce() async throws {
        let id = UUID()
        try await ServiceStub.service { _ in .init(status: 204, type: "") }.deleteDraft(id, grant: grant)
        XCTAssertEqual(ServiceStub.requests.map(\.request.httpMethod), ["DELETE"])
        XCTAssertEqual(ServiceStub.requests.first?.request.url?.lastPathComponent, id.uuidString.lowercased())
    }
}

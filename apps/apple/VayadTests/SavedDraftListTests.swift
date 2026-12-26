import XCTest
@testable import Vayad

final class SavedDraftListTests: XCTestCase {
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil))
    }
    /// Three drafts: the second is an earlier revision, the last holds prices only.
    private static let ids = [UUID(), UUID(), UUID()]
    private static func answer(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        let query = seen.request.url?.query(percentEncoded: false) ?? "", today = Dates.today()
        if seen.request.httpMethod != "GET" { return .init(body: "[{\"draft_id\":\"\(ids[0])\"}]") }
        if query.hasPrefix("select=draft_id,client:snapshot->content->>client_name,") {
            return .init(body: """
                [{"draft_id":"\(ids[0])","client":"Harbor Café","number":"INV-0042","total":"450.00","due":"2027-02-01"},
                 {"draft_id":"\(ids[1])","client":"River Lane Studio","number":null,"total":"9000.00","due":"2027-01-01"}]
                """)
        }
        if query.hasPrefix("select=draft_id&") { return .init(body: "[{\"draft_id\":\"\(ids[0])\"},{\"draft_id\":\"\(ids[1])\"}]") }
        if query.hasPrefix("select=previous_draft_id") { return .init(body: "[{\"previous_draft_id\":\"\(ids[1])\"}]") }
        let days = [today, today, "2026-01-05"]
        let rows = zip(ids, days).map { "{\"id\":\"\($0)\",\"currency\":\"PHP\",\"created_at\":\"\($1)T08:00:00Z\",\"items\":[],\"archive\":null}" }
        return .init(body: query.contains("archive=not.is.null") ? "[]" : "[" + rows.joined(separator: ",") + "]")
    }

    @MainActor func testTheListShowsWhoAndHowMuch() async throws {
        let list = SavedDraftList(), service = ServiceStub.service { Self.answer($0) }
        await list.load(service, grant)
        XCTAssertEqual(list.shown.map(\.client), ["Harbor Café", ""], "Earlier revisions wait behind their own button")
        XCTAssertEqual(list.shown.first?.amount, Money.format(string: "450.00", currency: "PHP"))
        XCTAssertTrue(list.hasEarlier)
        list.showsEarlier = true
        XCTAssertEqual(list.shown.count, 3)
        list.order = .amount
        XCTAssertEqual(list.shown.map(\.client), ["River Lane Studio", "Harbor Café", ""])
        list.order = .due
        XCTAssertEqual(list.shown.map(\.client), ["River Lane Studio", "Harbor Café", ""])
        list.order = .recent
        list.period = .month
        XCTAssertEqual(list.shown.count, 2)
        for words in ["cafe", "inv-0042", "450"] {
            list.words = words
            XCTAssertEqual(list.shown.map(\.client), ["Harbor Café"], words)
        }
        list.words = "nobody"
        XCTAssertTrue(list.shown.isEmpty)
        XCTAssertTrue(list.isFiltered)
        list.clearFilters()
        XCTAssertEqual(list.shown.count, 3)
    }

    @MainActor func testArchivingCanBeTakenBack() async throws {
        let list = SavedDraftList(), service = ServiceStub.service { Self.answer($0) }
        await list.load(service, grant)
        let row = try XCTUnwrap(list.rows.first)
        await list.move(row, service, grant)
        XCTAssertEqual(list.rows.map(\.id), [Self.ids[1], Self.ids[2]])
        XCTAssertEqual(list.moved?.to, .archived)
        await list.undo(service, grant)
        XCTAssertEqual(list.rows.map(\.id), Self.ids)
        XCTAssertNil(list.moved)
        await list.show(.archived, service, grant)
        XCTAssertTrue(list.rows.isEmpty)
    }

    @MainActor func testAnUnconfirmedMoveReadsTheListAgain() async throws {
        let list = SavedDraftList()
        let service = ServiceStub.service { $0.request.httpMethod == "GET" ? Self.answer($0) : .init(status: 503) }
        await list.load(service, grant)
        await list.move(try XCTUnwrap(list.rows.first), service, grant)
        XCTAssertEqual(list.rows.count, 3)
        XCTAssertEqual(list.message, "We couldn’t confirm the move. Check the refreshed folders.")
        XCTAssertNil(list.moved)
    }

    @MainActor func testAFailedRefreshKeepsTheRows() async throws {
        let list = SavedDraftList()
        await list.load(ServiceStub.service { _ in .init(status: 503) }, grant)
        guard case .failed = list.state else { return XCTFail("Nothing was loaded") }
        await list.load(ServiceStub.service { Self.answer($0) }, grant)
        await list.load(ServiceStub.service { _ in .init(status: 503) }, grant)
        XCTAssertEqual(list.rows.count, 3)
        XCTAssertFalse(list.message.isEmpty)
    }
}

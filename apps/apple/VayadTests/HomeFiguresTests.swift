import XCTest
@testable import Vayad

@MainActor final class HomeFiguresTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))
    private static let summary = #"""
    {"starts_at":"2026-11-25T00:00:00Z","as_of":"2026-12-25T00:00:00Z","personal_client_count":4,
     "currencies":[{"currency":"PHP","complete_count":9,"legacy_count":1,"provisional_total":"62400.00"}]}
    """#
    private static let nothing = #"{"currencies":[],"personal_client_count":0}"#
    private static let whole = UUID(), prices = UUID(), earlier = UUID()

    /// An account with three saved drafts, or with none.
    private func service(summary: String = summary, status: Int = 200, drafts: Bool = true, profile: Bool = true) -> AccountService {
        ServiceStub.service { seen in
            let path = seen.request.url?.path ?? "", query = seen.request.url?.query ?? ""
            if path == "/api/v1/personal/summary" { return .init(status: status, body: summary) }
            if path == "/rest/v1/business_profiles" { return .init(body: profile ? #"[{"profile":{"use":"business","name":"NasrinAI"}}]"# : "[]") }
            if path == "/rest/v1/invoice_drafts" {
                let rows = [Self.earlier, Self.whole, Self.prices].map {
                    "{\"id\":\"\($0)\",\"currency\":\"PHP\",\"created_at\":\"2026-12-24T02:00:00Z\",\"items\":[{\"quantity\":\"1\",\"unit_price\":\"5.00\"}]}"
                }
                return .init(body: drafts ? "[" + rows.joined(separator: ",") + "]" : "[]")
            }
            if query.hasPrefix("select=previous_draft_id") { return .init(body: "[{\"previous_draft_id\":\"\(Self.earlier)\"}]") }
            if query.contains("client:") {
                return .init(body: "[{\"draft_id\":\"\(Self.whole)\",\"client\":\" Haven Interiors \",\"number\":\"EST-105\",\"total\":\"12400.00\"}]")
            }
            return .init(body: "[{\"draft_id\":\"\(Self.whole)\"}]")
        }
    }

    func testHomeShowsTheLastDraftsAndTheirTotals() async throws {
        let home = HomeFigures()
        XCTAssertEqual(home.shape, .waiting)
        await home.load(service(), grant)
        XCTAssertEqual(home.shape, .work)
        XCTAssertFalse(home.needsSetup)
        guard case .ready(let rows) = home.drafts, case .ready(let totals) = home.totals else { return XCTFail("Nothing to show") }
        XCTAssertEqual(rows.map(\.id), [Self.whole, Self.prices], "An earlier revision is not news")
        XCTAssertEqual(rows[0].summary, .init(client: "Haven Interiors", number: "EST-105", total: "12400.00"))
        XCTAssertNil(rows[1].summary)
        XCTAssertEqual(rows[1].items, 1)
        XCTAssertEqual(totals.currencies.first?.provisional_total, "62400.00")
        XCTAssertTrue(ServiceStub.requests.contains { $0.request.url?.query == "period=30d" })
    }

    func testANewAccountIsStartedOff() async throws {
        let home = HomeFigures()
        await home.load(service(summary: Self.nothing, drafts: false, profile: false), grant)
        XCTAssertEqual(home.shape, .start)
        XCTAssertTrue(home.needsSetup)
        // Without the totals nobody can say that there is nothing yet.
        await home.load(service(status: 503, drafts: false), grant)
        XCTAssertEqual(home.shape, .work)
        XCTAssertEqual(home.totals, .failed(.unavailable))
        XCTAssertEqual(home.drafts, .ready([]))
    }

    func testAnotherPeriodNeverShowsTheOldTotal() async throws {
        let home = HomeFigures(), service = service()
        await home.load(service, grant)
        home.period = .quarter
        XCTAssertEqual(home.totals, .loading)
        await home.loadTotals(service, grant)
        XCTAssertEqual(ServiceStub.requests.last?.request.url?.query, "period=90d")
        guard case .ready = home.totals else { return XCTFail("No totals") }
    }

    func testEachProblemHasItsOwnWords() async throws {
        for (status, problem) in [(401, HomeFigures.Problem.signIn), (403, .signIn), (422, .tooMany), (500, .unavailable)] {
            let home = HomeFigures()
            await home.loadTotals(service(status: status), grant)
            XCTAssertEqual(home.totals, .failed(problem), "\(status)")
        }
    }

    func testTotalsThatCannotBeRightAreRefused() {
        XCTAssertNotNil(DraftTotals.read(Data(Self.summary.utf8)))
        for (part, wrong) in [(#""62400.00""#, #""62400.0""#), (#""62400.00""#, "null"), (#""62400.00""#, #""-1.00""#),
                              (#""PHP""#, #""XXX""#), (#""complete_count":9"#, #""complete_count":0"#), (#""legacy_count":1"#, #""legacy_count":-1"#),
                              ("}]}", #"},{"currency":"PHP","complete_count":0,"legacy_count":1,"provisional_total":null}]}"#)] {
            let text = Self.summary.replacingOccurrences(of: part, with: wrong)
            XCTAssertNotEqual(text, Self.summary)
            XCTAssertNil(DraftTotals.read(Data(text.utf8)), wrong)
        }
    }
}

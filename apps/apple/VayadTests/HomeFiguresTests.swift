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
    private static let saved = (1...6).map { _ in UUID() }

    /// An account with six saved invoices, or with none.
    private func service(summary: String = summary, status: Int = 200, invoices: Bool = true, profile: Bool = true) -> AccountService {
        ServiceStub.service { seen in
            switch seen.request.url?.path ?? "" {
            case "/api/v1/personal/summary": .init(status: status, body: summary)
            case "/rest/v1/business_profiles": .init(body: profile ? #"[{"profile":{"use":"business","name":"NasrinAI"}}]"# : "[]")
            case "/api/v1/personal/invoices": .init(body: "{\"next\":null,\"invoices\":[\(invoices ? Self.saved.map(Self.row).joined(separator: ",") : "")]}")
            default: .init(status: 404)
            }
        }
    }
    private static func row(_ id: UUID) -> String {
        #"{"id":"\#(id)","root_id":"\#(id)","number":"INV-0105","client_id":null,"client_name":" Haven Interiors ","issue_date":"2026-12-20","due_date":"2027-01-03","currency":"PHP","total":"12400.00","balance":"12400.00","state":"due","saved_at":"2026-12-24T02:00:00Z"}"#
    }

    func testHomeShowsTheLastInvoicesAndWhatWasInvoiced() async throws {
        let home = HomeFigures()
        XCTAssertEqual(home.shape, .waiting)
        await home.load(service(), grant)
        XCTAssertEqual(home.shape, .work)
        XCTAssertFalse(home.needsSetup)
        guard case .ready(let rows) = home.invoices, case .ready(let totals) = home.totals else { return XCTFail("Nothing to show") }
        XCTAssertEqual(rows.map(\.id), Array(Self.saved.prefix(HomeFigures.recentCount)))
        XCTAssertEqual(rows.first?.line.client, "Haven Interiors")
        XCTAssertEqual(rows.first?.line.amount, Money.format(string: "12400.00", currency: "PHP"))
        XCTAssertEqual(totals.currencies.first?.provisional_total, "62400.00")
        XCTAssertTrue(ServiceStub.requests.contains { $0.request.url?.query == "period=30d" })
    }

    func testANewAccountIsStartedOff() async throws {
        let home = HomeFigures()
        await home.load(service(summary: Self.nothing, invoices: false, profile: false), grant)
        XCTAssertEqual(home.shape, .start)
        XCTAssertTrue(home.needsSetup)
        // Without the totals nobody can say that there is nothing yet.
        await home.load(service(status: 503, invoices: false), grant)
        XCTAssertEqual(home.shape, .work)
        XCTAssertEqual(home.totals, .failed(.unavailable))
        XCTAssertEqual(home.invoices, .ready([]))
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

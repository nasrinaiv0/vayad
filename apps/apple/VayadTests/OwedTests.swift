import XCTest
@testable import Vayad

@MainActor final class OwedTests: XCTestCase {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("vayad-owed-" + UUID().uuidString)
    private let suite = "vayad-tests." + UUID().uuidString
    private var file: OwedFile { OwedFile(folder: folder) }
    private let json = Data(#"""
    {"money":[{"currency":"PHP","due":"1250.50","overdue":"500.00","due_count":2,"overdue_count":1},
              {"currency":"USD","due":"0.00","overdue":"70.00","due_count":0,"overdue_count":1}],
     "clients":[{"id":"cc000000-0000-4000-8000-000000000001","name":"North Studio","currency":"PHP","due":"250.50","overdue":"500.00"},
                {"id":null,"name":null,"currency":"USD","due":"0.00","overdue":"70.00"}]}
    """#.utf8)

    override func setUp() async throws { try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true) }
    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
        UserDefaults().removePersistentDomain(forName: suite)
    }

    private func store(_ reply: @escaping @Sendable () async throws -> Data) throws -> OwedStore {
        OwedStore(file: file, defaults: try XCTUnwrap(UserDefaults(suiteName: suite)), fetch: { _ in try await reply() })
    }
    private let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))

    func testAmountsReachTheWidgetFileOnlyWhenAllowed() async throws {
        let json = json
        let owed = try store { json }
        await owed.load(grant, premium: true)
        guard case .ready(let report) = owed.state else { return XCTFail("Not loaded") }
        XCTAssertEqual(report.clients.count, 2)
        var saved = try XCTUnwrap(file.read())
        XCTAssertEqual([saved.due, saved.overdue], [2, 2])
        XCTAssertNil(saved.amounts)
        let hidden = try String(contentsOf: file.url!, encoding: .utf8)
        for secret in ["500", "1,250", "1250", "North", "test"] { XCTAssertFalse(hidden.contains(secret), secret) }

        owed.showsAmounts = true
        saved = try XCTUnwrap(file.read())
        XCTAssertEqual(saved.amounts?.map(\.currency), ["PHP", "USD"])
        XCTAssertEqual(saved.amounts?[0].overdue, Money.format(string: "500.00", currency: "PHP"))
        XCTAssertNil(saved.amounts?[1].due, "Nothing due in dollars")
        owed.showsAmounts = false
        XCTAssertNil(file.read()?.amounts, "Turning it off removes the amounts at once")
        owed.forget()
        XCTAssertNil(file.read())
        XCTAssertFalse(owed.showsAmounts, "The next person decides again")
    }

    func testAReplyAfterSignOutLeavesNothingBehind() async throws {
        let json = json
        let owed = try store { try await Task.sleep(for: .milliseconds(80)); return json }
        async let loading: Void = owed.load(grant, premium: true)
        try await Task.sleep(for: .milliseconds(20))
        owed.forget()
        await loading
        XCTAssertNil(file.read())
    }

    func testAFailureKeepsTheLastFiguresAndFreeHasNone() async throws {
        let json = json
        let good = try store { json }
        await good.load(grant, premium: true)
        let failing = try store { throw APIError.offline }
        await failing.load(grant, premium: true)
        guard case .failed = failing.state else { return XCTFail("The failure must show") }
        XCTAssertEqual(file.read()?.due, 2)
        await failing.load(grant, premium: false)
        XCTAssertEqual(file.read()?.premium, false)
        XCTAssertEqual(file.read()?.due, 0)
    }

    func testSiriSaysAmountsOnlyWhenAllowedAndFresh() {
        let now = Date()
        var saved = OwedSnapshot(premium: true, due: 2, overdue: 1, amounts: nil, savedAt: now)
        XCTAssertNil(OwedAnswer.spoken(saved, now: now))
        saved.amounts = [.init(currency: "PHP", due: "₱1,250.50", overdue: "₱500.00"), .init(currency: "USD", due: nil, overdue: "$70.00")]
        XCTAssertEqual(OwedAnswer.spoken(saved, now: now), "Overdue: ₱500.00 and $70.00. Due: ₱1,250.50.")
        XCTAssertNil(OwedAnswer.spoken(saved, now: now.addingTimeInterval(86_400 * 2)), "Old figures are not today's answer")
        XCTAssertNil(OwedAnswer.spoken(nil, now: now))
        saved = OwedSnapshot(premium: true, due: 0, overdue: 0, amounts: [], savedAt: now)
        XCTAssertEqual(OwedAnswer.spoken(saved, now: now), "Nobody owes you right now.")
        saved.premium = false
        XCTAssertNil(OwedAnswer.spoken(saved, now: now))
    }

    func testAPlaceToGoIsUsedOnceAndDoesNotWaitForever() {
        let router = AppRouter()
        let now = Date()
        router.open(.client("Maria"), now: now)
        XCTAssertEqual(router.take(now: now.addingTimeInterval(30)), .client("Maria"))
        XCTAssertNil(router.take(now: now.addingTimeInterval(31)))
        router.open(.newInvoice, now: now)
        XCTAssertNil(router.take(now: now.addingTimeInterval(600)))
        XCTAssertEqual(AppRoute(url: WidgetLink.owed), .owed)
        XCTAssertEqual(AppRoute(url: WidgetLink.newInvoice), .newInvoice)
        for other in ["vayad-widget://client?name=Maria", "https://vayad.nasrinai.com/owed", "vayad-widget://"] {
            XCTAssertNil(AppRoute(url: URL(string: other)!), other)
        }
    }

    func testTheClientPageReadsTheServiceReply() throws {
        let page = Data(#"""
        {"id":"cc000000-0000-4000-8000-000000000001","name":"North Studio","email":"","design":null,
         "money":[{"currency":"PHP","collected":"700.00","due":"0.00","overdue":"500.00"}],"estimate_count":1,
         "estimates":[{"id":"cd000000-0000-4000-8000-000000000001","number":null,"issue_date":"2026-12-01","due_date":"2026-12-20",
                       "currency":"PHP","total":"1200.00","balance":"500.00","state":"overdue"}],
         "activity":[{"kind":"payment","at":"2026-12-20T08:00:00.123456Z","label":"Estimate","currency":"PHP","amount":"700.00",
                      "paid_on":"2026-12-20","payment_id":"ce000000-0000-4000-8000-000000000001"}]}
        """#.utf8)
        let profile = try ClientProfile.decode(page)
        XCTAssertEqual(profile.estimates[0].state, .overdue)
        XCTAssertEqual(profile.estimates[0].shown, "500.00")
        XCTAssertEqual(profile.activity[0].kind, .payment)
        XCTAssertThrowsError(try ClientProfile.decode(Data(String(decoding: page, as: UTF8.self)
            .replacingOccurrences(of: #""state":"overdue""#, with: #""state":"issued""#).utf8)))
    }

    func testTodayIsThePersonsOwnDay() throws {
        let late = try Date("2026-12-24T17:30:00Z", strategy: .iso8601)
        XCTAssertEqual(Dates.today(late, in: TimeZone(identifier: "Asia/Manila")!), "2026-12-25")
        XCTAssertEqual(Dates.today(late, in: TimeZone(identifier: "UTC")!), "2026-12-24")
    }
}

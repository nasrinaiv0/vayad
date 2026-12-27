import XCTest
@testable import Vayad

/// Schedules that repeat a saved draft: what the app asks for, what it says, and what it never promises.
@MainActor final class RecurringTests: XCTestCase {
    private nonisolated static let rule = "ab000000-0000-4000-8000-000000000001", source = "cd000000-0000-4000-8000-000000000001"
    private nonisolated static let other = "cd000000-0000-4000-8000-000000000002"
    private let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600),
                                             user: .init(id: UUID(), email: nil, factors: nil), refresh_token: "test")

    private nonisolated static func rules(enabled: Bool = true) -> String {
        """
        [{"id":"\(rule)","source_draft_id":"\(source)","cadence":"monthly","timezone":"Asia/Manila",
          "next_run_at":"2027-01-31T16:00:00+00:00","last_generated_at":"2026-12-31T16:05:12.345678+00:00","enabled":\(enabled)}]
        """
    }

    /// The account database and the service, with one schedule and two saved drafts.
    private func service(complete: Bool = true, works: Bool = true, change: ServiceStub.Answer = .init(status: 201)) -> AccountService {
        ServiceStub.service { seen in
            let path = seen.request.url?.path ?? "", query = seen.request.url?.query ?? ""
            switch (path, seen.request.httpMethod) {
            case ("/rest/v1/recurring_draft_rules", "GET"): return .init(body: Self.rules())
            case ("/rest/v1/recurring_draft_rules", _): return change
            case ("/rest/v1/rpc/recurring_drafts_worker_available", _): return .init(body: String(works))
            case ("/api/v1/capabilities", _): return .init(body: #"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":\#(complete)}"#)
            case ("/rest/v1/invoice_drafts", _):
                return .init(body: "[" + [Self.source, Self.other].map {
                    #"{"id":"\#($0)","currency":"PHP","created_at":"2026-12-20T02:00:00.123456+00:00","items":[{"quantity":"1","unit_price":"5.00"}]}"#
                }.joined(separator: ",") + "]")
            case ("/rest/v1/invoice_draft_snapshots", _):
                if query.hasPrefix("select=previous") { return .init(body: "[]") }
                if query.hasPrefix("select=draft_id&") { return .init(body: #"[{"draft_id":"\#(Self.source)"},{"draft_id":"\#(Self.other)"}]"#) }
                return .init(body: #"[{"draft_id":"\#(Self.source)","client":"Dirk","number":"INV-0104","total":"10000.00"},{"draft_id":"\#(Self.other)","client":"","number":"","total":"5.00"}]"#)
            default: return .init(status: 404)
            }
        }
    }

    func testShowsTheSchedulesAndTheDraftsWithoutOne() async throws {
        let desk = RecurringDesk()
        await desk.load(service(), grant)
        XCTAssertEqual(desk.shape, .ready)
        XCTAssertTrue(desk.runnerWorks)
        XCTAssertEqual(desk.rules.first?.cadence, .monthly)
        XCTAssertEqual(desk.sources[try XCTUnwrap(UUID(uuidString: Self.source))]?.line, "Dirk · INV-0104")
        // The first draft has a schedule already. The second has neither a client nor a number.
        XCTAssertEqual(desk.free.map { $0.id.uuidString.lowercased() }, [Self.other])
        XCTAssertEqual(desk.free.first?.summary?.line, "")
        let asked = ServiceStub.requests.map { $0.request.url?.query ?? "" }
        XCTAssertTrue(asked.contains { $0.contains("owner_id=eq.\(grant.user.id.uuidString.lowercased())") && $0.contains("limit=100") })
    }

    func testAnOlderInvoiceIsFoundOnALaterPage() async throws {
        let source = UUID(), newer = (0...50).map { _ in UUID() }
        func row(_ id: UUID) -> String { #"{"id":"\#(id)","currency":"PHP","created_at":"2026-12-20T02:00:00Z","items":[{"quantity":"1","unit_price":"5.00"}]}"# }
        let first = "[" + newer.map(row).joined(separator: ",") + "]", second = "[" + row(source) + "]", ids = newer + [source]
        let service = ServiceStub.service { seen in
            let path = seen.request.url?.path ?? "", query = seen.request.url?.query ?? ""
            switch path {
            case "/rest/v1/recurring_draft_rules": return .init(body: "[]")
            case "/rest/v1/rpc/recurring_drafts_worker_available": return .init(body: "true")
            case "/api/v1/capabilities": return .init(body: #"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":true}"#)
            case "/rest/v1/invoice_drafts": return .init(body: query.contains("offset=") ? second : first)
            case "/rest/v1/invoice_draft_snapshots":
                if query.hasPrefix("select=previous") { return .init(body: "[]") }
                let asked = ids.filter { query.contains($0.uuidString.lowercased()) }
                if query.hasPrefix("select=draft_id&") { return .init(body: "[" + asked.map { #"{"draft_id":"\#($0)"}"# }.joined(separator: ",") + "]") }
                return .init(body: "[" + asked.map { #"{"draft_id":"\#($0)","client":"Dirk","number":"INV-0001","total":"5.00"}"# }.joined(separator: ",") + "]")
            default: return .init(status: 404)
            }
        }
        let desk = RecurringDesk()
        await desk.load(service, grant)
        XCTAssertFalse(desk.free.contains { $0.id == source })
        let opened = RecurringDesk()
        await opened.load(service, grant, for: source)
        XCTAssertTrue(opened.free.contains { $0.id == source })
        XCTAssertFalse(opened.hasOlder)
    }

    func testOldSchedulesStayWithoutWholeDrafts() async {
        let desk = RecurringDesk()
        await desk.load(service(complete: false), grant)
        XCTAssertEqual(desk.shape, .ready)
        XCTAssertFalse(desk.takesNew)
        XCTAssertEqual(desk.rules.count, 1)
        XCTAssertTrue(desk.free.isEmpty)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/rest/v1/invoice_drafts" })
    }

    func testSavesWhatThePersonChose() async throws {
        let desk = RecurringDesk(), service = service()
        await desk.load(service, grant)
        let id = try XCTUnwrap(UUID(uuidString: Self.other))
        let answer = await desk.save(.init(source_draft_id: id, cadence: .weekly, start_date: "2027-01-04", timezone: "Asia/Manila"), service, grant)
        XCTAssertEqual(answer, .saved)
        XCTAssertFalse(desk.isBusy)
        let sent = try XCTUnwrap(ServiceStub.requests.first { $0.request.httpMethod == "POST" && $0.request.url?.path.hasSuffix("rules") == true })
        XCTAssertEqual(sent.json?.keys.sorted(), ["cadence", "source_draft_id", "start_date", "timezone"])
        XCTAssertEqual(sent.json?["cadence"] as? String, "weekly")
        XCTAssertEqual(sent.json?["start_date"] as? String, "2027-01-04")
    }

    func testChangesOnlyTheScheduleThatThePersonSaw() async throws {
        let rows = #"[{"id":"\#(Self.rule)"}]"#
        let desk = RecurringDesk(), service = service(change: .init(body: rows))
        await desk.load(service, grant)
        let rule = try XCTUnwrap(desk.rules.first)
        let paused = await desk.pauseOrResume(rule, service, grant)
        XCTAssertEqual(paused, .paused)
        let cancelled = await desk.cancel(rule, service, grant)
        XCTAssertEqual(cancelled, .cancelled)
        let changes = ServiceStub.requests.filter { ["PATCH", "DELETE"].contains($0.request.httpMethod) }
        XCTAssertEqual(changes.map(\.request.httpMethod), ["PATCH", "DELETE"])
        XCTAssertEqual(changes.first?.json?["enabled"] as? Bool, false)
        XCTAssertTrue(changes.allSatisfy { $0.request.url?.query == "id=eq.\(Self.rule)&enabled=eq.true&select=id" })
        XCTAssertTrue(changes.allSatisfy { $0.request.value(forHTTPHeaderField: "Prefer") == "return=representation" })
    }

    func testSaysWhyAChangeDidNotHappen() async throws {
        let desk = RecurringDesk(), gone = service(change: .init(body: "[]"))
        await desk.load(gone, grant)
        let rule = try XCTUnwrap(desk.rules.first)
        let changed = await desk.cancel(rule, gone, grant)
        XCTAssertEqual(changed, .changed)
        XCTAssertEqual(RecurringAnswer.problem(APIError.server(409)), .taken)
        XCTAssertEqual(RecurringAnswer.problem(APIError.server(400)), .refused)
        XCTAssertEqual(RecurringAnswer.problem(APIError.server(0)), .unknown)
        XCTAssertEqual(RecurringAnswer.problem(APIError.offline), .unknown)
        XCTAssertEqual(RecurringAnswer.problem(APIError.server(403)), .failed)
        XCTAssertTrue(RecurringAnswer.changed.isProblem)
        XCTAssertFalse(RecurringAnswer.cancelled.isProblem)
    }

    func testDatesAreThoseOfTheSchedule() throws {
        let rule = try XCTUnwrap(JSONDecoder().decode([RecurringRule].self, from: Data(Self.rules().utf8)).first)
        // 16:00 in London is midnight of the next day in Manila.
        XCTAssertTrue(rule.next(runnerWorks: true).contains("Feb"), rule.next(runnerWorks: true))
        XCTAssertTrue(rule.next(runnerWorks: true).hasPrefix("Next run"))
        XCTAssertTrue(rule.next(runnerWorks: true).hasSuffix("Asia/Manila"))
        XCTAssertTrue(rule.next(runnerWorks: false).hasPrefix("Due "))
        XCTAssertTrue(try XCTUnwrap(rule.last).contains("Jan"))
        let paused = try XCTUnwrap(JSONDecoder().decode([RecurringRule].self, from: Data(Self.rules(enabled: false).utf8)).first)
        XCTAssertEqual(paused.next(runnerWorks: true), "Paused")
        XCTAssertEqual(Dates.moment("not a date", zone: "Asia/Manila"), "not a date")
    }

    func testTheFirstRunStartsTodayWhereTheScheduleLives() throws {
        // Still the 24th in New York, already the 25th in Manila.
        let now = try XCTUnwrap(Dates.moment("2026-12-24T23:30:00Z"))
        for (name, day) in [("Asia/Manila", "2026-12-25"), ("America/New_York", "2026-12-24")] {
            let zone = try XCTUnwrap(TimeZone(identifier: name))
            let days = NewRecurringRule.days(in: zone, now: now)
            XCTAssertEqual(Dates.today(days.lowerBound, in: zone), day)
            XCTAssertEqual(Int((days.upperBound.timeIntervalSince(days.lowerBound) / 86_400).rounded()), 730)
        }
    }

    func testReadsWhatTheSchedulesMade() async throws {
        let service = ServiceStub.service { _ in
            .init(body: #"[{"draft_id":"\#(Self.other)","timezone":"Asia/Manila","scheduled_at":"2026-11-30T16:00:00+00:00","generated_at":"2026-12-01T01:00:00+00:00"}]"#)
        }
        let runs = try await service.recurringRuns(grant)
        XCTAssertTrue(try XCTUnwrap(runs.first).created.contains("Dec"))
        XCTAssertTrue(try XCTUnwrap(runs.first).scheduled.hasPrefix("Scheduled for "))
        XCTAssertTrue(ServiceStub.requests.first?.request.url?.query?.contains("limit=30") == true)
    }
}

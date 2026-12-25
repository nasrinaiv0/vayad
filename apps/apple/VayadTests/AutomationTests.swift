import XCTest
@testable import Vayad

final class AutomationTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))
    private let saved = #"""
    {"name":"Collection","timezone":"Asia/Manila","pace":"calm","steps":[
      {"name":"Before the due date","schedule":{"anchor":"due_date","offset_days":-3,"local_time":"09:00"},"clauses":[
        {"when":{"any":[{"fact":"reply_observed","equals":true},{"not":{"fact":"recipient_valid"}}]},"then":"request_review"},
        {"when":{"all":[{"fact":"payment_status","any_of":["unpaid","partially_paid"]},{"fact":"outstanding_minor","op":"gt","value":1000000}]},"then":"send_reminder"}],
       "otherwise":"record_activity","channel":"whatsapp","tone":"warm"},
      {"name":"Day 7","schedule":{"anchor":"due_date","offset_days":7,"local_time":"09:00"},"clauses":[{"when":{"fact":"moon","phase":"full"},"then":"notify_owner"}],
       "otherwise":"send_reminder","profile_checkpoint":7}],
     "policy":{"max_sends":4,"min_spacing_hours":20,"quiet_hours":{"start":"21:00","end":"08:00"},"business_days_only":true,
       "missed_run_grace_hours":6,"acknowledge_payment":true,"include_owner_email":true,"include_owner_phone":false,"include_payment_link":true}}
    """#

    private func rule() throws -> AutomationRule { try JSONDecoder().decode(AutomationRule.self, from: Data(saved.utf8)) }

    func testAPlanIsReadAndWrittenBackWhole() throws {
        let rule = try rule()
        XCTAssertEqual(rule.steps[0].channel, .whatsapp)
        XCTAssertEqual(rule.steps[0].clauses[0].when, .any([.fact(.reply_observed, is: true), .not(.fact(.recipient_valid, is: true))]))
        XCTAssertEqual(rule.steps[0].clauses[1].when, .all([.payment([.unpaid, .partially_paid]), .measure(.outstanding_minor, .gt, 1_000_000)]))
        XCTAssertEqual(rule.checks, 5)
        XCTAssertEqual(rule.steps[1].channel, .email)
        guard case .other = rule.steps[1].clauses[0].when else { return XCTFail("Nobody knows this check") }

        // A yes that was left out is written out. Everything else comes back as it was.
        let whole = saved.replacingOccurrences(of: #""fact":"recipient_valid"}"#, with: #""fact":"recipient_valid","equals":true}"#)
        let expected = try JSONSerialization.jsonObject(with: Data(whole.utf8)) as? NSDictionary
        XCTAssertEqual(try JSONSerialization.jsonObject(with: AccountService.json(rule)) as? NSDictionary, expected)
    }

    func testANewStepLeavesOutWhatTheServiceLeavesOut() throws {
        var step = AutomationRule.Step(name: "Reminder", schedule: .init(offset_days: 3),
                                       clauses: [.init(when: .open, then: .reminder)])
        XCTAssertTrue(step.sendsMessage)
        func keys() throws -> [String]? { (try JSONSerialization.jsonObject(with: AccountService.json(step)) as? [String: Any])?.keys.sorted() }
        XCTAssertEqual(try keys(), ["clauses", "name", "otherwise", "schedule"])
        step.channel = .sms
        XCTAssertEqual(try keys(), ["channel", "clauses", "name", "otherwise", "schedule"])
        XCTAssertEqual(AutomationRule.Condition(AutomationRule.Condition.answered.json), .answered)
    }

    private func answer(block: String = #""channel not available yet""#, second: String = "Day 7", check: String = "") -> String {
        #"""
        {"digest":"\#(String(repeating: "a", count: 64))","occurrences":[
          {"step_index":0,"step_name":"Before the due date","local":"2027-01-07T09:00:00+08:00","utc":"2027-01-07T01:00:00+00:00","note":""},
          {"step_index":1,"step_name":"\#(second)","local":"2027-01-18T09:00:00+08:00","utc":"2027-01-18T01:00:00+00:00","note":"moved to a business day"}],
         "simulation":[
          {"step_index":0,"step":"Before the due date","branch":"else-if-1","action":"send_reminder","blocked_by_safety":\#(block),"path":"outstanding","profile_checkpoint":null},
          {"step_index":1,"step":"\#(second)","branch":"else","action":"send_reminder","blocked_by_safety":null,"path":"outstanding","profile_checkpoint":7}]\#(check)}
        """#
    }

    private func tryOut(_ body: String) async throws -> AutomationForecast {
        let trial = AutomationTrial(try rule(), issued: "2026-12-25", due: "2027-01-10",
                                    facts: .init(try XCTUnwrap(ReminderTrial(.unpaid, amount: "12000", currency: "PHP"))))
        return try await ServiceStub.service { _ in .init(body: body) }.tryOut(trial, grant: grant)
    }

    func testADryRunShowsWhatWouldGoOutAndWhatWaits() async throws {
        let check = #","check":{"problems":[{"step_index":null,"message":"Add a day 30 check."}],"messages":[{"action":"send_reminder","subject":"Hello","text":"Hi {{client_name}}"}],"channels":[{"channel":"email","ready":true},{"channel":"whatsapp","ready":false},{"channel":"pigeon","ready":true}]}"#
        let forecast = try await tryOut(answer(check: check))
        XCTAssertEqual(forecast.rows.map(\.wouldSend), [false, true])
        XCTAssertEqual(forecast.rows[0].block, "channel not available yet")
        XCTAssertEqual(forecast.problems.first?.message, "Add a day 30 check.")
        XCTAssertEqual(AutomationRule.Channel.allCases.filter(forecast.isReady), [.email])

        let sent = try XCTUnwrap(ServiceStub.requests.last?.json)
        XCTAssertEqual(sent.keys.sorted(), ["approved_at", "due_date", "facts", "issue_date", "rule"])
        XCTAssertEqual((sent["facts"] as? [String: Any])?["outstanding_minor"] as? Int, 1_200_000)

        let older = try await tryOut(answer())
        XCTAssertTrue(older.problems.isEmpty && older.isReady(.email) && !older.isReady(.whatsapp))
    }

    func testAnAnswerThatDoesNotFitThePlanIsRefused() async throws {
        let good = answer()
        for bad in [answer(second: "Day 8"), answer(block: #""""#),
                    good.replacingOccurrences(of: #""branch":"else-if-1""#, with: #""branch":"if""#),
                    good.replacingOccurrences(of: #","path":"outstanding","profile_checkpoint":7"#, with: #","path":"paid","profile_checkpoint":7"#),
                    good.replacingOccurrences(of: #""blocked_by_safety":null,"#, with: ""),
                    good.replacingOccurrences(of: "2027-01-18T01:00:00+00:00", with: "2027-01-18T02:00:00+00:00"),
                    good.replacingOccurrences(of: #""step_index":1"#, with: #""step_index":0"#)] {
            XCTAssertNotEqual(bad, good)
            do {
                _ = try await tryOut(bad)
                XCTFail(bad)
            } catch { XCTAssertEqual(error as? APIError, .decoding) }
        }
    }
}

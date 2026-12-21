import XCTest
@testable import Vayad

final class ReminderPlanTests: XCTestCase {
    private typealias Object = [String: Any]
    private let date = Date(timeIntervalSince1970: 1_798_761_600) // 2027-01-01 UTC
    private let days = [-3, 0, 7, 30]

    private func template() throws -> Data {
        let steps = days.map { day -> Object in
            var step: Object = [
                "name": "Reminder \(day)",
                "schedule": ["anchor": "due_date", "offset_days": day, "local_time": "09:00"],
                "clauses": [["when": ["fact": "reply_observed", "equals": false], "then": "send_reminder"]],
                "otherwise": "record_activity"
            ]
            if day > 0 { step["profile_checkpoint"] = day }
            return step
        }
        return try JSONSerialization.data(withJSONObject: [
            "name": "Collection", "timezone": "Europe/Paris", "steps": steps,
            "policy": ["max_sends": 4, "business_days_only": false, "min_spacing_hours": 20,
                       "quiet_hours": ["start": "21:00", "end": "08:00"]]
        ] as Object)
    }

    func testEditsKeepTheTemplateAndLocalInvoiceDays() throws {
        let source = try template()
        var plan = try ReminderPlan(template: source)
        XCTAssertEqual(plan.zone, "Europe/Paris")
        plan.times[2] = "11:45"
        plan.maxSends = 2
        plan.businessDays = true
        let body = try plan.request(issue: date, due: date, approved: date,
                                    deviceZone: XCTUnwrap(TimeZone(identifier: "Pacific/Honolulu")), trial: nil)
        let request = try XCTUnwrap(JSONSerialization.jsonObject(with: body) as? Object)
        XCTAssertEqual(request["issue_date"] as? String, "2026-12-31")
        XCTAssertEqual(request["due_date"] as? String, "2026-12-31")
        XCTAssertEqual(request["approved_at"] as? String, date.ISO8601Format())
        XCTAssertNil(request["facts"])
        let rule = try XCTUnwrap(request["rule"] as? Object)
        let steps = try XCTUnwrap(rule["steps"] as? [Object])
        let original = try XCTUnwrap(JSONSerialization.jsonObject(with: source) as? Object)
        let originals = try XCTUnwrap(original["steps"] as? [Object])
        XCTAssertEqual(steps[2]["clauses"] as? NSArray, originals[2]["clauses"] as? NSArray)
        XCTAssertEqual((steps[2]["schedule"] as? Object)?["local_time"] as? String, "11:45")
        XCTAssertEqual(steps[2]["profile_checkpoint"] as? Int, 7)
        let policy = try XCTUnwrap(rule["policy"] as? Object)
        XCTAssertEqual(policy["max_sends"] as? Int, 2)
        XCTAssertEqual(policy["business_days_only"] as? Bool, true)
        XCTAssertEqual((policy["quiet_hours"] as? Object)?["end"] as? String, "08:00")
        XCTAssertEqual(try ReminderPlan(template: source).times[2], "09:00")
    }

    func testOnlyUserAmountsAndScenarioFactsGoToThePreview() throws {
        let plan = try ReminderPlan(template: template())
        let trial = try XCTUnwrap(ReminderTrial(.reply, amount: "12096.03", currency: "PHP"))
        let request = try plan.request(issue: date, due: date, trial: trial)
        let data = try XCTUnwrap(JSONSerialization.jsonObject(with: request) as? Object)
        XCTAssertEqual(Set(data.keys), ["issue_date","due_date","approved_at","facts","rule"])
        let facts = try XCTUnwrap(data["facts"] as? Object)
        XCTAssertEqual(facts["outstanding_minor"] as? Int, 1_209_603)
        XCTAssertEqual(facts["reply_observed"] as? Bool, true)
        XCTAssertEqual(ReminderTrial(.paid, amount: "", currency: "PHP")?.balance, 0)
        XCTAssertEqual(ReminderTrial(.unpaid, amount: "1099", currency: "JPY")?.balance, 1099)
        for bad in ["", "0", "0.1", "-1", "2.234", "1000000000000001"] {
            XCTAssertNil(ReminderTrial(.unpaid, amount: bad, currency: "JPY"))
        }
        XCTAssertNil(ReminderTrial(.unpaid, amount: "1", currency: "XXX"))
    }

    func testPreviewBalancesUseTheCurrencyScaleAndBoundedMinorUnits() {
        for (currency, digits) in Money.minorDigits {
            let smallest = digits == 0 ? "1" : "0." + String(repeating:"0", count:digits - 1) + "1"
            XCTAssertEqual(ReminderTrial(.unpaid, amount:smallest, currency:currency)?.balance, 1, currency)
            XCTAssertNil(ReminderTrial(.unpaid, amount:smallest + (digits == 0 ? ".0" : "0"), currency:currency))
        }
        for invalid in ["1.", ".2", "1.0.0", "1.2\n", "1.000", "01\u{200B}", "+2", "0.00", "10000000000000.01"] {
            XCTAssertNil(ReminderTrial(.unpaid, amount:invalid, currency:"PHP"), invalid)
        }
        XCTAssertEqual(ReminderTrial(.unpaid, amount:"10000000000000.00", currency:"PHP")?.balance, 1_000_000_000_000_000)
    }

    func testLocalBalancesKeepExactMinorUnitsAndRejectGrouping() throws {
        let fr = Locale(identifier: "fr_FR")
        let us = Locale(identifier: "en_US")
        func balance(_ input: String, _ locale: Locale, _ currency: String = "EUR") -> Int? {
            ReminderTrial(.unpaid, amount: input, currency: currency, locale: locale)?.balance
        }
        XCTAssertEqual(balance("12,50", fr), 1_250)
        XCTAssertEqual(balance("0,01", fr), 1)
        XCTAssertEqual(balance("12.50", us), 1_250)
        XCTAssertEqual(balance("١٢٫٥٠", Locale(identifier: "ar_EG")), 1_250)
        XCTAssertEqual(balance("1200", fr, "JPY"), 1_200)
        XCTAssertNil(balance("0,01", fr, "JPY"))
        XCTAssertNil(balance("12,50", us))
        for invalid in ["1,234", "12.50", "1.234,50", "1 234,50", "12,,1", "1,0x", "1e2", "⅓", "1,"] {
            XCTAssertNil(balance(invalid, fr), invalid)
        }
    }

    func testMalformedStepsAndInvalidEditsCannotBeSubmitted() throws {
        let raw = String(decoding: try template(), as: UTF8.self)
        for (before,after) in [("09:00","25:00"),("due_date","issue_date"),("Europe","Unknown"),
                               ("send_reminder","other"),("profile_checkpoint","missing")] {
            XCTAssertThrowsError(try ReminderPlan(template: Data(raw.replacingOccurrences(of: before, with: after).utf8)))
        }
        var plan = try ReminderPlan(template: template())
        XCTAssertThrowsError(try plan.request(issue: date, due: date.addingTimeInterval(-86400), trial: nil))
        plan.times[0] = "12:70"
        XCTAssertThrowsError(try plan.request(issue: date, due: date, trial: nil))
    }

    private func response(_ simulation: [Object]?) throws -> Data {
        let dates = ["2027-01-01", "2027-01-04", "2027-01-11", "2027-02-03"]
        let rows = days.enumerated().map { i, day -> Object in
            ["step_index": i, "step_name": "Reminder \(day)", "local": dates[i] + "T09:00:00+01:00",
             "utc": dates[i] + "T08:00:00Z", "note": ""]
        }
        var body: Object = ["digest": String(repeating: "c", count: 64), "occurrences": rows]
        body["simulation"] = simulation
        return try JSONSerialization.data(withJSONObject: body)
    }

    func testOnlyUnblockedEmailActionsLightTheReminderWires() throws {
        let plan = try ReminderPlan(template: template())
        let dates = try plan.read(response(nil), trial: nil)
        XCTAssertNil(dates.route)
        XCTAssertFalse(dates.rows.contains(where: \.wouldSend))
        for scenario in [ReminderTrial.Situation.paid, .reply, .dispute, .proof] {
            let trial = try XCTUnwrap(ReminderTrial(scenario, amount: "10", currency: "EUR"))
            let rows = days.enumerated().map { i, day -> Object in
                ["step_index": i, "step": "Reminder \(day)", "branch": "else", "action": "record_activity",
                 "path": scenario == .paid ? "paid" : "review", "blocked_by_safety": NSNull(), "profile_checkpoint": NSNull()]
            }
            let result = try plan.read(response(rows), trial: trial)
            XCTAssertEqual(result.route, scenario == .paid ? .paid : .review)
            XCTAssertFalse(result.rows.contains(where: \.wouldSend), scenario.rawValue)
        }
    }

    func testReopeningReviewPreservesTheReasonWhenEditingABalance() throws {
        for situation in ReminderTrial.Situation.allCases {
            let trial = try XCTUnwrap(ReminderTrial(situation, amount: "10", currency: "EUR"))
            let edited = try XCTUnwrap(ReminderTrial(trial.reviewChoice, amount: "25", currency: "EUR"))
            XCTAssertEqual(edited.balance, 2500)
            switch situation {
            case .dispute, .proof, .reply: XCTAssertEqual(edited.situation, situation)
            case .unpaid, .paid: XCTAssertEqual(edited.situation, .reply)
            }
        }
    }

    func testIncompleteOrContradictoryHoldsCannotIncreasePreviewedSends() throws {
        var plan = try ReminderPlan(template: template())
        plan.maxSends = 2
        let trial = try XCTUnwrap(ReminderTrial(.unpaid, amount: "30", currency: "USD"))
        let simulation = days.enumerated().map { i, day -> Object in
            var row: Object = ["step_index": i, "step": "Reminder \(day)", "branch": "if",
                               "action": "send_reminder", "path": "outstanding",
                               "blocked_by_safety": NSNull(), "profile_checkpoint": NSNull()]
            if day > 0 {
                row["profile_checkpoint"] = day
                row["blocked_by_safety"] = "send limit reached"
            }
            return row
        }
        let schedule = try plan.read(response(simulation), trial: trial)
        XCTAssertEqual(schedule.rows.map(\.block), [nil, nil, "send limit reached", "send limit reached"])
        XCTAssertEqual(schedule.rows.map(\.wouldSend), [true, true, false, false])
        for field in ["blocked_by_safety", "profile_checkpoint"] {
            var edited = simulation
            edited[0].removeValue(forKey: field)
            XCTAssertThrowsError(try plan.read(response(edited), trial: trial), field)
        }
        for (field, value) in [("blocked_by_safety", nil), ("profile_checkpoint", nil),
                               ("blocked_by_safety", NSNull()), ("profile_checkpoint", NSNull()),
                               ("blocked_by_safety", "  ")] as [(String, Any?)] {
            var edited = simulation
            edited[2][field] = value
            XCTAssertThrowsError(try plan.read(response(edited), trial: trial), field)
        }
    }

    func testOnlyCompleteMatchingResultsCanLightAPath() throws {
        let plan = try ReminderPlan(template: template())
        let trial = try XCTUnwrap(ReminderTrial(.reply, amount: "30", currency: "USD"))
        let simulation = days.enumerated().map { i, day -> Object in
            ["step_index": i, "step": "Reminder \(day)", "branch": "else", "action": "record_activity",
             "path": "review", "blocked_by_safety": NSNull(), "profile_checkpoint": NSNull()]
        }
        let schedule = try plan.read(response(simulation), trial: trial)
        XCTAssertEqual(schedule.route, .review)
        XCTAssertEqual(schedule.rows.count, 4)
        var mismatched = simulation
        for (field,value) in [("step_index",2), ("action","send_reminder"), ("step","Changed"),
                              ("path","outstanding"), ("profile_checkpoint",30)] as [(String,Any)] {
            mismatched[0] = simulation[0]
            mismatched[0][field] = value
            XCTAssertThrowsError(try plan.read(response(mismatched), trial: trial))
        }
        XCTAssertThrowsError(try plan.read(response(Array(simulation.dropLast())), trial: trial))
        XCTAssertThrowsError(try plan.read(response(simulation), trial: nil))
        XCTAssertThrowsError(try plan.read(response(simulation), trial: ReminderTrial(.paid, amount: "", currency: "PHP")))
    }
}

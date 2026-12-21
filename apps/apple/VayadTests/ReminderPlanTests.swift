import XCTest
@testable import Vayad

final class ReminderPlanTests: XCTestCase {
    private typealias Object = [String: Any]
    private let date = Date(timeIntervalSince1970: 1_798_761_600) // 2027-01-01 UTC

    private func template() throws -> Data {
        let steps = [-3, 0, 7, 30].map { day -> Object in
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

    func testOnlyCompleteMatchingResultsCanLightAPath() throws {
        let plan = try ReminderPlan(template: template())
        let trial = try XCTUnwrap(ReminderTrial(.reply, amount: "30", currency: "USD"))
        let days = [-3, 0, 7, 30]
        let rows = days.enumerated().map { i, day -> Object in
            let local = "2027-01-0\(i+1)T09:00:00+01:00"
            return ["step_index": i, "step_name": "Reminder \(day)", "local": local,
                    "utc": "2027-01-0\(i+1)T08:00:00Z", "note": ""]
        }
        let simulation = days.enumerated().map { i, day -> Object in
            ["step_index": i, "step": "Reminder \(day)", "branch": "else", "action": "record_activity",
             "path": "review", "blocked_by_safety": NSNull()]
        }
        func response(_ edits: [Object]) throws -> Data {
            try JSONSerialization.data(withJSONObject: ["digest": String(repeating: "c", count: 64),
                "occurrences": rows, "simulation": edits] as Object)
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

import Foundation

/// Used only by tools.verify_apple_reminders. The two passes exercise the
/// production request encoder, server template and response decoder together.
@main
enum ReminderCheck {
    static func main() throws {
        let checking = CommandLine.arguments.last == "check"
        guard let input = readLine() else { fatalError("Missing group collection template") }
        let template = try ReminderPlan(template: Data(input.utf8))
        var count = 0

        func compare(_ plan: ReminderPlan, due: Date, trial: ReminderTrial?, asOf: Date? = nil,
                     firstMissed: Bool = false, expectedDueUTC: String? = nil) throws {
            count += 1
            if !checking {
                let issue = due.addingTimeInterval(-30 * 86400)
                let body = try plan.request(issue: issue, due: due, approved: asOf ?? issue,
                                            deviceZone: .gmt, trial: trial)
                print(String(decoding: body, as: UTF8.self))
                return
            }
            guard let line = readLine() else { fatalError("Missing response \(count)") }
            let forecast = try plan.read(Data(line.utf8), trial: trial)
            let flags = forecast.rows.map(\.wouldSend)
            // A missed reminder doesn't spend an email slot.
            let first = firstMissed ? 1 : 0
            let eligible = first..<(first + plan.maxSends)
            let expected = (0..<4).map { index in
                trial?.situation == .unpaid && eligible.contains(index)
            }
            precondition(flags == expected, "Wrong email paths at case \(count), \(plan.zone)")
            precondition((forecast.rows.first?.block == "missed run") == firstMissed)
            if let expectedDueUTC {
                let actual = try Date(forecast.rows[1].utc, strategy: .iso8601)
                precondition(actual.ISO8601Format() == expectedDueUTC, "Wrong due time for \(plan.zone)")
            }
        }

        let zones = ["Asia/Manila", "America/Los_Angeles", "Europe/Paris", "Asia/Kathmandu",
                     "Australia/Lord_Howe", "Pacific/Auckland", "America/St_Johns", "UTC"]
        let dates = ["2027-03-14", "2027-03-28", "2027-10-31", "2027-11-07", "2027-04-04", "2027-10-03"]
        let trials = ReminderTrial.Situation.allCases.map { situation in
            ReminderTrial(situation, amount: "12,50", currency: "EUR", locale: Locale(identifier: "fr_FR"))
        }
        precondition(trials.allSatisfy { $0 != nil })
        for zone in zones {
            for day in dates {
                let due = try Date(day + "T12:00:00Z", strategy: .iso8601)
                for (weekdays, clock) in [(false, "02:15"), (true, "01:45")] {
                    var plan = template
                    plan.zone = zone
                    plan.times = ["10:30", clock, "12:45", "09:00"]
                    plan.businessDays = weekdays
                    let expected: String?
                    switch (zone, day, weekdays) {
                    case ("America/Los_Angeles", "2027-03-14", false): expected = "2027-03-14T10:00:00Z"
                    case ("America/Los_Angeles", "2027-03-14", true): expected = "2027-03-15T08:45:00Z"
                    case ("Europe/Paris", "2027-10-31", false): expected = "2027-10-31T00:15:00Z"
                    case ("Europe/Paris", "2027-10-31", true): expected = "2027-11-01T00:45:00Z"
                    default: expected = nil
                    }
                    for cap in 1...4 {
                        plan.maxSends = cap
                        for trial in [nil] + trials {
                            try compare(plan, due: due, trial: trial, expectedDueUTC: expected)
                        }
                    }
                }
            }
        }

        // Refresh the same 09:00 courtesy reminder before, at and after the
        // service's six-hour grace limit. Only one email is available.
        var plan = template
        plan.zone = "UTC"
        plan.maxSends = 1
        let due = try Date("2027-01-07T12:00:00Z", strategy: .iso8601)
        let unpaid = ReminderTrial(.unpaid, amount: "1", currency: "PHP")
        try compare(plan, due: due, trial: unpaid, asOf: Date("2027-01-04T14:59:00Z", strategy: .iso8601))
        try compare(plan, due: due, trial: unpaid, asOf: Date("2027-01-04T15:00:00Z", strategy: .iso8601))
        try compare(plan, due: due, trial: unpaid, asOf: Date("2027-01-04T15:01:00Z", strategy: .iso8601),
                    firstMissed: true)
        if checking {
            precondition(readLine() == nil, "Extra responses")
            print("Verified \(count) Apple reminder previews, including the missed-run boundary.")
        }
    }
}

import Foundation

/// Used only by tools.verify_apple_reminders. The two passes send the app's own plans, changes and test situations
/// through the service's Python code, and read every answer the way the app does.
@main
enum ReminderCheck {
    struct Case {
        let rule: AutomationRule
        let due: Date
        let scenario: PlanScenario
        var approved: Date?
        let check: (AutomationForecast) -> Bool
        let about: String
    }

    static func main() throws {
        guard let input = readLine() else { fatalError("Missing group collection template") }
        let template = try JSONDecoder().decode(AutomationRule.self, from: Data(input.utf8))
        let cases = try clocks(template) + flows(template) + changes(template) + apps(template) + missed(template)
        guard CommandLine.arguments.last == "check" else {
            for item in cases { print(try request(item)) }
            return
        }
        for (index, item) in cases.enumerated() {
            guard let line = readLine() else { fatalError("Missing response \(index + 1)") }
            let answer = try JSONDecoder().decode(ForecastAnswer.self, from: Data(line.utf8))
            let forecast = try AutomationForecast(answer, for: item.rule)
            precondition(item.check(forecast), "Wrong answer for case \(index + 1), \(item.about)")
        }
        precondition(readLine() == nil, "Extra responses")
        print("Verified \(cases.count) Apple reminder previews, including the missed-run boundary.")
    }

    private static func request(_ item: Case) throws -> String {
        let issued = item.due.addingTimeInterval(-30 * 86_400)
        let trial = AutomationTrial(item.rule, issued: Dates.today(issued, in: .gmt), due: Dates.today(item.due, in: .gmt),
                                    approved: item.approved ?? issued, facts: item.scenario.facts)
        return String(decoding: try JSONEncoder().encode(trial), as: UTF8.self)
    }

    private static func day(_ text: String) throws -> Date { try Date(text + "T12:00:00Z", strategy: .iso8601) }
    private static func sends(_ scenario: PlanScenario) -> Bool { scenario == .unpaid || scenario == .partial }

    /// The first plan in eight time zones on the days their clocks change. The untouched plan comes first, so that the
    /// Python side can compare it with its own.
    private static func clocks(_ template: AutomationRule) throws -> [Case] {
        let zones = ["Asia/Manila", "America/Los_Angeles", "Europe/Paris", "Asia/Kathmandu",
                     "Australia/Lord_Howe", "Pacific/Auckland", "America/St_Johns", "UTC"]
        let dates = ["2027-03-14", "2027-03-28", "2027-10-31", "2027-11-07", "2027-04-04", "2027-10-03"]
        let known = ["America/Los_Angeles 2027-03-14 false": "2027-03-14T10:00:00Z", "America/Los_Angeles 2027-03-14 true": "2027-03-15T08:45:00Z",
                     "Europe/Paris 2027-10-31 false": "2027-10-31T00:15:00Z", "Europe/Paris 2027-10-31 true": "2027-11-01T00:45:00Z"]
        var cases = [Case(rule: template, due: try day("2027-01-07"), scenario: .unpaid, check: { $0.problems.isEmpty }, about: "the untouched plan")]
        for zone in zones {
            for date in dates {
                for (weekdays, clock) in [(false, "02:15"), (true, "01:45")] {
                    var rule = template
                    rule.timezone = zone
                    rule.policy.business_days_only = weekdays
                    for (index, time) in ["10:30", clock, "12:45", "09:00"].enumerated() { rule.steps[index].schedule.local_time = time }
                    let place = "\(zone) \(date) \(weekdays)", due = try day(date)
                    for cap in 1...4 {
                        rule.policy.max_sends = cap
                        for scenario in PlanScenario.allCases {
                            let flags = (0..<4).map { sends(scenario) && $0 < cap }
                            cases.append(Case(rule: rule, due: due, scenario: scenario, check: { forecast in
                                forecast.rows.map(\.wouldSend) == flags && (known[place].map { $0 == forecast.rows[1].date.ISO8601Format() } ?? true)
                            }, about: "\(place) \(scenario) \(cap)"))
                        }
                    }
                }
            }
        }
        return cases
    }

    /// Every ready-made flow in every situation. The service has nothing to correct in any of them.
    private static func flows(_ template: AutomationRule) throws -> [Case] {
        let due = try day("2027-06-15")
        return PlanStarter.all(from: template).flatMap { starter in
            PlanScenario.allCases.map { scenario in
                Case(rule: starter.rule, due: due, scenario: scenario, check: { forecast in
                    let messages = forecast.rows.filter(\.wouldSend).count
                    return forecast.problems.isEmpty && !forecast.messages.isEmpty && (sends(scenario) ? messages > 0 : messages == 0)
                }, about: "\(starter.id) \(scenario)")
            }
        }
    }

    /// Every kind of step at every place, then moved, copied and removed. The service has nothing to correct in what the
    /// app builds. Only a last "Stop here" that is moved or copied leaves steps behind it, and the service says so.
    private static func changes(_ template: AutomationRule) throws -> [Case] {
        let due = try day("2027-06-15")
        var cases: [Case] = []
        func add(_ outcome: PlanDraft.Outcome, _ about: String, stopsEarly: Bool = false) -> PlanDraft? {
            guard case .success(let change) = outcome else { return nil }
            cases.append(Case(rule: change.plan.rule, due: due, scenario: .unpaid, check: { $0.problems.count == (stopsEarly ? 1 : 0) }, about: about))
            return change.plan
        }
        for starter in PlanStarter.all(from: template) {
            let plan = PlanDraft(starter.rule)
            for kind in PlanDraft.StepKind.allCases {
                for place in 0...plan.rule.steps.count {
                    let about = "\(starter.id) with \(kind) at \(place)", stops = kind == .stop && place == plan.rule.steps.count
                    guard let next = add(plan.inserting(kind, at: place), about), let index = next.index(of: next.keys.max() ?? 0) else { continue }
                    _ = add(next.moving(index, by: 1), about + ", later")
                    _ = add(next.moving(index, by: -1), about + ", earlier", stopsEarly: stops)
                    _ = add(next.copying(index), about + ", twice", stopsEarly: stops)
                }
            }
            for index in plan.rule.steps.indices { _ = add(plan.removing(index), "\(starter.id) without \(index)") }
            for action in [AutomationRule.Action.notify, .review, .stop] { _ = add(plan.answering(action), "\(starter.id) answered with \(action)") }
        }
        return cases
    }

    /// Only email can send. A step for another app is planned, and waits.
    private static func apps(_ template: AutomationRule) throws -> [Case] {
        let due = try day("2027-06-15")
        return AutomationRule.Channel.allCases.map { channel in
            var rule = template
            rule.steps[1].channel = channel
            return Case(rule: rule, due: due, scenario: .unpaid, check: { forecast in
                forecast.isReady(channel) == (channel == .email) && forecast.rows[1].wouldSend == (channel == .email)
                    && (channel == .email || forecast.rows[1].block == "channel not available yet")
            }, about: "\(channel)")
        }
    }

    /// The same 09:00 reminder before, at and after the service's six hours of grace. Only one email is allowed, and a
    /// missed one doesn't use it up.
    private static func missed(_ template: AutomationRule) throws -> [Case] {
        var rule = template
        rule.timezone = "UTC"
        rule.policy.max_sends = 1
        let due = try day("2027-01-07")
        return try [("14:59", false), ("15:00", false), ("15:01", true)].map { time, late in
            let approved = try Date("2027-01-04T\(time):00Z", strategy: .iso8601)
            return Case(rule: rule, due: due, scenario: .unpaid, approved: approved, check: { forecast in
                (forecast.rows[0].block == "missed run") == late && forecast.rows.map(\.wouldSend) == (late ? [false, true, false, false] : [true, false, false, false])
            }, about: "approved at \(time)")
        }
    }
}

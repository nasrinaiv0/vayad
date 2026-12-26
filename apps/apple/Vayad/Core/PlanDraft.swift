import Foundation

/// A plan being changed. These are the web app's rules (planModel.ts). They keep a new step from landing somewhere it
/// can't stay. The service checks the result again and has the last word.
struct PlanDraft: Hashable, Sendable {
    typealias Rule = AutomationRule
    typealias Action = AutomationRule.Action
    typealias Condition = AutomationRule.Condition
    typealias Clause = AutomationRule.Clause
    typealias Step = AutomationRule.Step

    enum StepKind: CaseIterable, Sendable { case reminder, wait, condition, tell, review, stop }
    /// Why a change isn't possible.
    enum Problem: Error, Hashable, Sendable {
        case fullPlan, tooManyMessages, tooManyChecks, fullStep, weekIsFull, noFreeDay, firstStep, lastStep
        case onlyReminder, dayTaken, tooClose
        case checkKeepsItsDay(Int), checkStays(Int)
    }
    struct Change: Hashable, Sendable {
        var plan: PlanDraft
        /// The step to look at afterwards.
        var key: Int?
        /// Day 7 or day 30 checks that stayed on their own, because the client's page shows them.
        var kept: [Int] = []
    }
    typealias Outcome = Result<Change, Problem>

    var rule: Rule
    /// One number for each step, kept while it moves, so the map can show where it went.
    private(set) var keys: [Int]
    /// What the person wrote for a step, by its number. Only a person's own plan has this. Its steps are reminders the
    /// person sends with one tap, so it holds nothing that only the service could do.
    var words: [Int: String]?

    init(_ rule: Rule) { self.init(rule: rule, keys: Array(rule.steps.indices.map { $0 + 1 })) }
    private init(rule: Rule, keys: [Int]) { self.rule = rule; self.keys = keys }

    static let checkDays = [7, 30]
    fileprivate static let messageLimit = 10, weeklyMessages = 3
    fileprivate static let day = 24 * 60, hour = 60

    var messageCount: Int { rule.steps.filter(\.sendsMessage).count }
    /// Checks the whole plan can still take.
    var room: Int { Rule.checkLimit - rule.checks }
    func index(of key: Int) -> Int? { keys.firstIndex(of: key) }

    // MARK: What every message does first

    /// What every message step does when the client answered, if the plan says so.
    var answer: Action? {
        let first = rule.steps.filter(\.sendsMessage).map { step -> Action? in
            guard let clause = step.clauses.first, clause.when == .answered else { return nil }
            return clause.then
        }
        guard let action = first.first ?? nil, first.allSatisfy({ $0 == action }) else { return nil }
        return action
    }

    // MARK: Changes

    /// Put a new step exactly between two others. `place` is the number of steps before it.
    func inserting(_ kind: StepKind, at place: Int) -> Outcome {
        var step: Step
        switch kind {
        case .reminder: step = Self.step("Reminder", [.init(when: .open, then: .reminder)])
        case .wait: step = Self.step("Check again")
        case .condition: step = Self.step("Check a condition", [.init(when: .fact(.reply_observed, is: true), then: .review),
                                                                .init(when: .payment([.partially_paid]), then: .notify)])
        case .tell: step = Self.step("Tell me", otherwise: .notify)
        case .review: step = Self.step("Ask me to review", otherwise: .review)
        // Nothing follows the last step, so a stop there needs no condition.
        case .stop where place == rule.steps.count: step = Self.step("Stop here", otherwise: .stop)
        case .stop: step = Self.step("Stop after a reply", [.init(when: .fact(.reply_observed, is: true), then: .stop)])
        }
        if kind == .reminder, let answer { step.clauses.insert(.init(when: .answered, then: answer), at: 0) }
        return placing(step, at: place)
    }

    func copying(_ index: Int) -> Outcome {
        var copy = rule.steps[index]
        copy.name = String(copy.name.prefix(73)) + " (copy)"
        copy.profile_checkpoint = nil
        let own = words?[keys[index]]
        return placing(copy, at: index + 1).map { change in
            var change = change
            if let own, let key = change.key { change.plan.words?[key] = own }
            return change
        }
    }

    /// The step's dates stay where they are. What it does changes places with its neighbour.
    func moving(_ index: Int, by step: Int) -> Outcome {
        var list = rows
        guard list.indices.contains(index), list.indices.contains(index + step) else { return .failure(step < 0 ? .firstStep : .lastStep) }
        let here = list[index], there = list[index + step]
        if here.step.isQuietCheck { return .failure(.checkKeepsItsDay(here.step.profile_checkpoint ?? 0)) }
        list[index + step] = here.on(there.step.schedule)
        // A quiet check belongs to its day, so nothing has to move the other way.
        if there.step.isQuietCheck { list.remove(at: index) } else { list[index] = there.on(here.step.schedule) }
        return settled(list, key: here.key)
    }

    func removing(_ index: Int) -> Outcome {
        let step = rule.steps[index]
        if step.isQuietCheck { return .failure(.checkStays(step.profile_checkpoint ?? 0)) }
        var list = rows
        guard let day = step.profile_checkpoint else {
            list.remove(at: index)
            return settled(list, key: nil).map { change in
                var change = change
                change.key = change.plan.keys.isEmpty ? nil : change.plan.keys[min(index, change.plan.keys.count - 1)]
                return change
            }
        }
        // The card stays where it is and only stops sending, so nobody looks for a step that vanished.
        var quiet = Self.quietCheck(day, after: nil, before: nil, gap: spacing)
        quiet.schedule = step.schedule
        list[index] = Row(key: list[index].key, step: quiet)
        return settled(list, key: list[index].key, kept: [day])
    }

    func saving(_ step: Step, at index: Int) -> Outcome {
        var list = rows
        list[index] = Row(key: list[index].key, step: step)
        return settled(list, key: list[index].key)
    }

    /// Change what happens in every message step when the client answered. Nil only holds the reminders.
    func answering(_ action: Action?) -> Outcome {
        let old = answer
        var next = self
        for index in rule.steps.indices where rule.steps[index].sendsMessage {
            let own = rule.steps[index].ownClauses(old)
            next.rule.steps[index].clauses = (action.map { [Clause(when: .answered, then: $0)] } ?? []) + own
        }
        if next.rule.steps.contains(where: { $0.clauses.count > Rule.clauseLimit }) { return .failure(.fullStep) }
        return next.room < 0 ? .failure(.tooManyChecks) : .success(Change(plan: next))
    }

    /// All steps of a ready-made flow, with new numbers so the map brings them in.
    func replacing(with rule: Rule) -> PlanDraft {
        let first = nextKey
        return PlanDraft(rule: rule, keys: rule.steps.indices.map { first + $0 })
    }
}

// MARK: - Days and distances

private struct Row {
    let key: Int
    var step: AutomationRule.Step

    func on(_ schedule: AutomationRule.Schedule) -> Row {
        var row = self
        row.step.schedule = schedule
        return row
    }
}

private extension PlanDraft {
    var rows: [Row] { zip(keys, rule.steps).map { Row(key: $0, step: $1) } }
    var nextKey: Int { (keys.max() ?? 0) + 1 }
    var spacing: Int { max(20, rule.policy.min_spacing_hours) * Self.hour }

    static func step(_ name: String, _ clauses: [Clause] = [], otherwise: Action = .note) -> Step {
        Step(name: name, schedule: .init(offset_days: 0), clauses: clauses, otherwise: otherwise)
    }

    static func clock(_ minutes: Int) -> String {
        let hours = minutes / hour, rest = minutes % hour
        return (hours < 10 ? "0" : "") + "\(hours)" + (rest < 10 ? ":0" : ":") + "\(rest)"
    }

    /// Steps in date order, each check on its day, and room in the message limit for a message just added.
    func settled(_ changed: [Row], key: Int?, kept: [Int] = []) -> Outcome {
        var list = changed
        if list.allSatisfy({ $0.step.isFromDue }) {
            list = list.enumerated().sorted { ($0.element.step.minute, $0.offset) < ($1.element.step.minute, $1.offset) }.map(\.element)
        }
        if words != nil { return settledOwn(list, key: key) }
        var fresh = max(nextKey, (changed.map(\.key).max() ?? 0) + 1), kept = kept
        for index in list.indices { list[index].step.profile_checkpoint = nil }
        for day in Self.checkDays {
            if let held = list.firstIndex(where: { $0.step.isFromDue && $0.step.schedule.offset_days == day }) {
                list[held].step.profile_checkpoint = day
                continue
            }
            let place = list.firstIndex { $0.step.isFromDue && $0.step.schedule.offset_days > day } ?? list.count
            let quiet = Self.quietCheck(day, after: place > 0 ? list[place - 1].step : nil, before: place < list.count ? list[place].step : nil, gap: spacing)
            list.insert(Row(key: fresh, step: quiet), at: place)
            fresh += 1
            kept.append(day)
        }
        guard list.count <= Rule.stepLimit else { return .failure(.fullPlan) }
        var next = PlanDraft(rule: rule, keys: list.map(\.key))
        next.rule.steps = list.map(\.step)
        // A new message is meant to go out. A limit the owner set lower than the plan stays as it is.
        let before = messageCount, now = next.messageCount, limit = rule.policy.max_sends
        if now > before, limit >= before { next.rule.policy.max_sends = min(Self.messageLimit, max(limit, now)) }
        return .success(Change(plan: next, key: key, kept: kept))
    }

    /// A person's own plan: one reminder a day at most, and at least one.
    func settledOwn(_ list: [Row], key: Int?) -> Outcome {
        if list.isEmpty { return .failure(.onlyReminder) }
        if Set(list.map(\.step.schedule.offset_days)).count != list.count { return .failure(.dayTaken) }
        if Self.crowded(list.map(\.step.minute)) { return .failure(.tooClose) }
        var next = self
        next.keys = list.map(\.key)
        next.rule.steps = list.map(\.step)
        next.rule.policy.max_sends = list.count
        next.words = words?.filter { next.keys.contains($0.key) }
        return .success(Change(plan: next, key: key))
    }

    static func quietCheck(_ day: Int, after: Step?, before: Step?, gap: Int) -> Step {
        func fits(_ time: Int) -> Bool {
            let at = day * Self.day + time
            if let after, after.isFromDue, at - after.minute < gap { return false }
            if let before, before.isFromDue, before.minute - at < gap { return false }
            return true
        }
        let times = [9 * hour] + (0..<24).map { $0 * hour }
        var step = Self.step("Day \(day) check")
        step.schedule = .init(offset_days: day, local_time: clock(times.first(where: fits) ?? 9 * hour))
        step.profile_checkpoint = day
        return step
    }

    func placing(_ content: Step, at place: Int) -> Outcome {
        let steps = rule.steps, message = content.sendsMessage
        if steps.count >= Rule.stepLimit { return .failure(.fullPlan) }
        if message, messageCount >= Self.messageLimit { return .failure(.tooManyMessages) }
        if content.clauses.reduce(0, { $0 + $1.when.checks }) > room { return .failure(.tooManyChecks) }
        guard let schedule = freeDay(place, message: message) else {
            return .failure(message && freeDay(place, message: false) != nil ? .weekIsFull : .noFreeDay)
        }
        var list = rows, step = content
        step.schedule = schedule
        let key = nextKey
        list.insert(Row(key: key, step: step), at: place)
        return settled(list, key: key)
    }

    /// The day a new step gets between its neighbours, or nil when no day keeps the distance clients are promised.
    func freeDay(_ place: Int, message: Bool) -> AutomationRule.Schedule? {
        let steps = rule.steps, gap = spacing
        let before = steps[..<place].last(where: \.isFromDue), after = steps[place...].first(where: \.isFromDue)
        let time = min(20 * Self.hour, max(9 * Self.hour, (before ?? after)?.clockMinutes ?? 9 * Self.hour))
        let low = before?.schedule.offset_days ?? -60, high = after?.schedule.offset_days ?? 120
        let wish = before == nil ? high - 4 : after == nil || high - low > 14 ? low + 7 : (low + high) / 2
        let sent = steps.filter { $0.isFromDue && $0.sendsMessage }.map(\.minute)
        guard low <= high else { return nil }
        let days = (low...high).sorted { (abs($0 - wish), $0) < (abs($1 - wish), $1) }
        let found = days.first { day in
            let at = day * Self.day + time
            if let before, at - before.minute < gap { return false }
            if let after, after.minute - at < gap { return false }
            return !message || !Self.crowded(sent + [at])
        }
        return found.map { .init(offset_days: $0, local_time: Self.clock(time)) }
    }

    /// More than three messages within any seven days.
    static func crowded(_ times: [Int]) -> Bool {
        let sorted = times.sorted()
        return sorted.indices.contains { $0 >= weeklyMessages && sorted[$0] - sorted[$0 - weeklyMessages] < 7 * day }
    }
}

extension AutomationRule.Step {
    fileprivate var isFromDue: Bool { schedule.anchor == .due_date }
    fileprivate var clockMinutes: Int {
        let parts = schedule.local_time.split(separator: ":").compactMap { Int($0) }
        return parts.count == 2 ? parts[0] * PlanDraft.hour + parts[1] : 0
    }
    fileprivate var minute: Int { schedule.offset_days * PlanDraft.day + clockMinutes }

    /// The day 7 and day 30 checks fill the client's page. This one does nothing else.
    var isQuietCheck: Bool { profile_checkpoint != nil && clauses.isEmpty && otherwise == .note }

    /// The step's own checks, without the one the "Needs review" branch of the map already shows.
    func ownClauses(_ answer: AutomationRule.Action?) -> [AutomationRule.Clause] {
        guard let answer, let first = clauses.first, first.then == answer, first.when == .answered else { return clauses }
        return Array(clauses.dropFirst())
    }

    /// A step with a choice of its own is drawn with branches. The usual "is it still owed" check is not one.
    func hasBranches(_ answer: AutomationRule.Action?) -> Bool {
        let own = ownClauses(answer)
        guard own.count == 1 else { return own.count > 1 }
        return own[0].when != .open && own[0].when != .owed
    }
}

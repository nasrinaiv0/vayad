import Foundation
import Observation

/// The plan someone is trying out: every change with its way back, and the latest dry run of it. Nothing here sends or
/// saves anything. It stays while Vayad is open, so a visit to another page doesn't lose it.
@MainActor @Observable final class PlanStudio {
    enum Shape: Equatable { case loading, ready, failed }
    enum Command: CaseIterable, Sendable { case earlier, later, copy, remove }
    /// What the last change did, or why it wasn't possible.
    enum Note: Equatable, Sendable {
        case changed(PlanStarter.Kind), copied(String), earlier(String), later(String), removed(String), kept([Int]), refused(PlanDraft.Problem)
        var canUndo: Bool { if case .refused = self { false } else { true } }
    }
    /// Why there is no dry run.
    enum Failure: Equatable, Sendable { case dueFirst, input, service(String), unavailable }
    /// Everything a dry run depends on. An answer about anything else is never shown.
    struct Query: Equatable, Sendable {
        let rule: AutomationRule
        let issue, due, approval: Date
        let scenario: PlanScenario
        let attempt: Int
    }
    private struct Answer { let query: Query, result: Result<AutomationForecast, Wrong> }
    private struct Wrong: Error { let failure: Failure }

    private(set) var shape = Shape.loading
    private(set) var starters: [PlanStarter] = []
    private(set) var plan: PlanDraft?
    private(set) var note: Note?
    private var past: [PlanDraft] = []
    private var future: [PlanDraft] = []
    private var answer: Answer?
    private var attempt = 0
    var issue: Date
    var due: Date
    var approval = Date()
    var scenario = PlanScenario.unpaid
    var allFolders = false
    var allClients = false

    init(issue: Date = Date(), due: Date? = nil) {
        self.issue = issue
        self.due = due ?? issue.addingTimeInterval(30 * 86_400)
    }

    @ObservationIgnored private static var kept: (owner: UUID, studio: PlanStudio)?

    /// The plan of this account. Another account starts with its own.
    static func open(for owner: UUID, issue: Date, due: Date) -> PlanStudio {
        if let kept, kept.owner == owner { return kept.studio }
        let studio = PlanStudio(issue: issue, due: due)
        kept = (owner, studio)
        return studio
    }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard plan == nil else { return }
        shape = .loading
        do {
            let rule = try await service.starterRule(grant)
            guard !Task.isCancelled, !rule.steps.isEmpty else { return }
            starters = PlanStarter.all(from: rule)
            plan = PlanDraft(rule)
            shape = .ready
        } catch { if !Task.isCancelled { shape = .failed } }
    }

    // MARK: The dry run

    var query: Query? { plan.map { Query(rule: $0.rule, issue: issue, due: due, approval: approval, scenario: scenario, attempt: attempt) } }
    private var current: Answer? { answer.flatMap { $0.query == query ? $0 : nil } }
    var forecast: AutomationForecast? { if case .success(let forecast)? = current?.result { forecast } else { nil } }
    var failure: Failure? { if case .failure(let wrong)? = current?.result { wrong.failure } else { nil } }
    var isChecking: Bool { current == nil }

    /// Waits a moment first, so that a row of quick changes asks the service once.
    func check(_ service: AccountService, _ grant: AccountService.Grant, after pause: Duration = .milliseconds(300)) async {
        guard let query, answer?.query != query else { return }
        let first = Dates.today(query.issue), last = Dates.today(query.due)
        guard first <= last else { return answer = Answer(query: query, result: .failure(Wrong(failure: .dueFirst))) }
        do {
            try await Task.sleep(for: pause)
            let trial = AutomationTrial(query.rule, issued: first, due: last, approved: query.approval, facts: query.scenario.facts)
            let forecast = try await service.tryOut(trial, grant: grant)
            guard !Task.isCancelled else { return }
            answer = Answer(query: query, result: .success(forecast))
        } catch {
            guard !Task.isCancelled, !(error is CancellationError) else { return }
            var failure = Failure.unavailable
            if case .server(422, let words)? = error as? APIError { failure = words.map { $0 == "Invalid draft input" ? .input : .service($0) } ?? .input }
            answer = Answer(query: query, result: .failure(Wrong(failure: failure)))
        }
    }

    func retry() { attempt += 1 }

    /// What has to change, by step. Nil holds what concerns the whole plan.
    var problems: [Int?: [String]] {
        // Dates that can't be worked out come back as one sentence that starts with the step it is about.
        if case .service(let words)? = failure, words.hasPrefix("Step "), let number = Int(words.dropFirst(5).prefix { $0.isNumber }),
           let count = plan?.rule.steps.count, (1...count).contains(number) {
            return [number - 1: [words]]
        }
        return Dictionary(grouping: forecast?.problems ?? [], by: \.step_index).mapValues { $0.map(\.message) }
    }

    // MARK: Changes

    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }
    var starter: PlanStarter? { plan.flatMap { PlanStarter.matching($0.rule, in: starters) } }

    func change(_ next: PlanDraft) {
        guard let plan, next.rule != plan.rule else { return }
        past = past.suffix(49) + [plan]
        future = []
        note = nil
        self.plan = next
    }

    /// Takes a change over, or says why it isn't possible. The answer is whether it was.
    @discardableResult func apply(_ outcome: PlanDraft.Outcome, _ words: Note? = nil) -> Bool {
        switch outcome {
        case .failure(let problem):
            note = .refused(problem)
            return false
        case .success(let done):
            change(done.plan)
            note = done.kept.isEmpty ? words : .kept(done.kept)
            return true
        }
    }

    func run(_ command: Command, on key: Int, of draft: PlanDraft? = nil) {
        guard let plan = draft ?? plan, let index = plan.index(of: key) else { return }
        let name = plan.rule.steps[index].name
        switch command {
        case .earlier: apply(plan.moving(index, by: -1), .earlier(name))
        case .later: apply(plan.moving(index, by: 1), .later(name))
        case .copy: apply(plan.copying(index), .copied(name))
        case .remove: apply(plan.removing(index), .removed(name))
        }
    }

    func use(_ starter: PlanStarter) {
        guard let plan else { return }
        change(plan.replacing(with: starter.applied(to: plan.rule, in: starters)))
        note = .changed(starter.id)
    }

    func undo() {
        guard let plan, let last = past.popLast() else { return }
        future.insert(plan, at: 0)
        note = nil
        self.plan = last
    }

    func redo() {
        guard let plan, !future.isEmpty else { return }
        past.append(plan)
        note = nil
        self.plan = future.removeFirst()
    }

    func dismissNote() { note = nil }
}

/// "09:00" as a moment a time picker can show, on a day that never matters.
enum PlanClock {
    static func date(_ clock: String) -> Date {
        let parts = clock.split(separator: ":").compactMap { Int($0) }
        return Date(timeIntervalSinceReferenceDate: parts.count == 2 ? Double(parts[0] * 3600 + parts[1] * 60) : 9 * 3600)
    }

    static func text(_ date: Date) -> String {
        let minutes = Int((date.timeIntervalSinceReferenceDate / 60).rounded(.down)) % 1440, day = (minutes + 1440) % 1440
        return String(format: "%02d:%02d", day / 60, day % 60)
    }
}

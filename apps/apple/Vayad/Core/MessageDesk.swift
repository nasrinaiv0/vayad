import Foundation
import Observation

/// The person's reminder plans. The service answers every change with all of them, so nothing is worked out here.
@MainActor @Observable
final class MessageDesk {
    enum Shape: Equatable, Sendable { case loading, failed(String), ready }
    enum Change: String, Sendable { case pause, `continue`, remove }
    private(set) var shape = Shape.loading
    private(set) var plans: [MessagePlan] = []
    private(set) var sender = MessageSender()
    private(set) var isBusy = false
    /// Counts the changes that worked, so a list that was asked for before one of them is not shown after it.
    @ObservationIgnored private var changes = 0

    /// The person's own words for a reminder that is ready, by plan and place. They stay until it goes out, also when
    /// its sheet is closed in between.
    private var ownWords: [String: String] = [:]
    /// Reminders that were just skipped or marked as sent. The service can't take that back, so it hears of it when
    /// Undo is gone.
    private var away: [UUID: Away] = [:]

    private struct Away {
        var isSending = false
        let wait: Task<Void, Never>
    }

    /// The messages to send now.
    var ready: [MessagePlan] { MessagePlan.ready(among: plans).filter { away[$0.id] == nil } }
    /// The message of a plan to send now, in the person's own words when they wrote some.
    func readyStep(of plan: MessagePlan) -> MessagePlan.Step? {
        guard away[plan.id] == nil, var step = plan.readyStep else { return nil }
        step.words = ownWords[Self.key(plan, step)] ?? step.words
        return step
    }
    /// Keeps other words for the message that is ready. The plan's own words, or none, end that.
    func write(_ words: String?, for plan: MessagePlan) {
        guard let step = plan.readyStep else { return }
        ownWords[Self.key(plan, step)] = words == step.words ? nil : words
    }
    private static func key(_ plan: MessagePlan, _ step: MessagePlan.Step) -> String { "\(plan.id)/\(step.position)" }

    /// Takes a reminder off every list at once and tells the service after `wait`. The answer takes it back, and is
    /// false when that is too late. `failed` hears why the service didn't take it.
    func putAway(_ step: MessagePlan.Step, of plan: MessagePlan, in app: MessagePlan.App, sent: Bool, _ service: AccountService,
                 _ grant: AccountService.Grant, wait: Duration = .seconds(8), failed: @escaping @MainActor (String) -> Void) -> () -> Bool {
        let id = plan.id
        guard away[id] == nil else { return { false } }
        let waiting = Task { [weak self] in
            try? await Task.sleep(for: wait)
            guard !Task.isCancelled, let self else { return }
            self.away[id]?.isSending = true
            let problem = await self.settle(step, of: plan, in: app, sent: sent, service, grant)
            self.away[id] = nil
            if let problem { failed(problem) }
        }
        away[id] = Away(wait: waiting)
        return { [weak self] in
            guard let self, let one = self.away[id], !one.isSending else { return false }
            one.wait.cancel()
            self.away[id] = nil
            return true
        }
    }
    /// Plans that still have something to send, or that wait for the person.
    var open: [MessagePlan] { plans.filter { $0.state != .finished } }

    /// The reminders of an invoice. They follow its first save. The invoice that was just sent knows only its newest
    /// one, so there its number and its client tell.
    func plan(for invoice: ClientProfile.Estimate, of client: UUID) -> MessagePlan? {
        if let root = invoice.root_id { return open.first { $0.estimate_id == root } }
        let number = invoice.number ?? ""
        return open.first { $0.estimate_id == invoice.id || (!number.isEmpty && $0.number == number && $0.client?.id == client) }
    }
    /// The reminders of an invoice that was saved again since. They know its first save, so its number and due date tell too.
    func plan(forSaved id: UUID, number: String, due: String) -> MessagePlan? {
        plans.first { $0.isActive && ($0.estimate_id == id || (!number.isEmpty && $0.number == number && $0.due_date == due)) }
    }
    func plan(_ id: UUID) -> MessagePlan? { plans.first { $0.id == id } }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        if case .failed = shape { shape = .loading }
        let known = changes
        // The name and the payment details are part of every message, so a list without them would show a wrong one.
        async let list = service.messagePlans(grant)
        async let profile = service.businessProfile(grant)
        do {
            let (found, business) = try await (list, profile)
            guard !Task.isCancelled else { return }
            if known == changes { plans = found }
            sender = MessageSender(name: business?.name ?? "", payments: business?.paymentMethods ?? [])
            shape = .ready
        } catch {
            if !Task.isCancelled, shape == .loading { shape = .failed(error.localizedDescription) }
        }
    }

    /// The answer for one of several invoices, so the caller can say which one failed and why.
    func begin(_ plan: NewMessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async throws {
        plans = try await service.startPlan(plan, grant: grant)
        changes += 1
    }

    /// A second look just before a message goes out. Nil when the service can't be asked.
    func check(_ plan: MessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> ReadyCheck? {
        guard !isBusy else { return nil }
        isBusy = true
        defer { isBusy = false }
        guard let now = try? await service.messagePlans(grant) else { return nil }
        plans = now
        changes += 1
        return ReadyCheck(plan, among: now)
    }

    // MARK: Changes. Nil when it worked, otherwise the sentence to show.

    func start(_ plan: NewMessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.startPlan(plan, grant: grant) }
    }

    func settle(_ step: MessagePlan.Step, of plan: MessagePlan, in app: MessagePlan.App, sent: Bool,
                _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        let problem = await ask { try await service.settle(step, of: plan.id, in: app, sent: sent, grant: grant) }
        if problem == nil { ownWords[Self.key(plan, step)] = nil }
        return problem
    }

    func change(_ plan: MessagePlan, _ change: Change, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        await ask { try await service.changePlan(plan.id, change.rawValue, grant: grant) }
    }

    /// Reminders that were just removed start again on the same days. Paused ones stay paused.
    func bringBack(_ plan: MessagePlan, _ service: AccountService, _ grant: AccountService.Grant) async -> String? {
        let new = plan.again()
        if let problem = await start(new, service, grant) { return problem }
        guard plan.state == .paused, let started = self.plan(new.id) else { return nil }
        return await change(started, .pause, service, grant)
    }

    private func ask(_ work: () async throws -> [MessagePlan]) async -> String? {
        // A second tap while the first one is on its way.
        guard !isBusy else { return String(localized: "Vayad is still saving your last change.") }
        isBusy = true
        defer { isBusy = false }
        do {
            plans = try await work()
            changes += 1
            return nil
        } catch { return error.localizedDescription }
    }
}

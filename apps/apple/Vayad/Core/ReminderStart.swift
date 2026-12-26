import Foundation
import Observation

/// Starts reminders for several invoices, one plan after the other, or gives the map to the ones that are running.
/// What has started stays started, also when a later one fails.
@MainActor @Observable final class ReminderStart {
    enum Shape: Equatable, Sendable { case loading, failed, ready }
    enum Work: Equatable, Sendable { case choosing, starting(Int, of: Int), done }
    struct Failure: Identifiable, Equatable, Sendable {
        let offer: ReminderOffer
        let reason: String
        var id: UUID { offer.id }
    }
    private struct Asked: Hashable {
        let invoice: UUID
        let steps: [NewMessagePlan.Step]
    }

    /// The person was asked about reminders that are running.
    let changes: Bool
    /// The one invoice that is open in the editor. Nil for every invoice of the chosen clients.
    let invoice: UUID?
    private(set) var shape: Shape
    private(set) var offers: [ReminderOffer]
    private(set) var work = Work.choosing
    private(set) var started: [ReminderOffer] = []
    private(set) var failed: [Failure] = []
    /// Every invoice that can start is chosen until the person takes its check away.
    private var off: Set<UUID> = []
    /// One number for each invoice and its days, made before the first request. A repeat then can't make a second plan.
    @ObservationIgnored private var ids: [Asked: UUID] = [:]

    init(invoice: UUID? = nil) {
        changes = false
        self.invoice = invoice
        shape = .loading
        offers = []
    }

    /// The running plans change while this works through them. The question stays the one that was asked.
    init(changes offers: [ReminderOffer]) {
        changes = true
        invoice = nil
        shape = .ready
        self.offers = offers
    }

    var ready: [ReminderOffer] { offers.filter(\.isReady) }
    var stopped: [ReminderOffer] { offers.filter { !$0.isReady } }
    var chosen: [ReminderOffer] { ready.filter { !off.contains($0.id) } }
    var isBusy: Bool { if case .starting = work { true } else { false } }

    func isChosen(_ offer: ReminderOffer) -> Bool { !off.contains(offer.id) }
    func toggle(_ offer: ReminderOffer) { if off.remove(offer.id) == nil { off.insert(offer.id) } }
    func toggleAll() { off = chosen.isEmpty ? [] : Set(ready.map(\.id)) }

    func load(_ own: OwnPlan, _ desk: MessageDesk, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard !changes, !isBusy else { return }
        if shape == .failed { shape = .loading }
        do {
            async let open = unpaid(own.people, service, grant)
            if desk.shape != .ready { await desk.load(service, grant) }
            let rows = try await open
            guard !Task.isCancelled, !isBusy, work != .done else { return }
            guard desk.shape == .ready else { return fail() }
            offers = rows.map { ReminderOffer($0.invoice, client: $0.client, reminders: own.plan.reminders, plans: desk.plans) }
            shape = .ready
        } catch { if !Task.isCancelled { fail() } }
    }
    private func unpaid(_ people: OwnPlan.People, _ service: AccountService, _ grant: AccountService.Grant) async throws -> [(invoice: ListedInvoice, client: ClientCard?)] {
        if let invoice { try await service.openInvoice(invoice, grant: grant) } else { try await service.openInvoices(of: people, grant: grant) }
    }
    /// A list that is on screen stays there.
    private func fail() { if shape == .loading { shape = .failed } }

    func start(_ desk: MessageDesk, _ service: AccountService, _ grant: AccountService.Grant) async {
        await go(work == .done ? failed.map(\.offer) : chosen, desk, service, grant)
    }

    private func go(_ asked: [ReminderOffer], _ desk: MessageDesk, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard !asked.isEmpty, !isBusy else { return }
        var missed: [Failure] = []
        failed = []
        for (index, offer) in asked.enumerated() {
            work = .starting(index + 1, of: asked.count)
            do {
                try await desk.begin(plan(offer), service, grant)
                started.append(offer)
            } catch {
                // An answer about this one invoice. Anything else would go wrong for the next invoice too.
                if let status = (error as? APIError)?.status, [404, 409, 422].contains(status) {
                    missed.append(Failure(offer: offer, reason: error.localizedDescription))
                } else {
                    missed += asked[index...].map { Failure(offer: $0, reason: String(localized: "Vayad couldn’t be reached.")) }
                    break
                }
            }
        }
        // The answer may have been lost after the service had saved the plan. Then the list knows it.
        if !missed.isEmpty { await desk.load(service, grant) }
        for failure in missed {
            if desk.plan(plan(failure.offer).id) != nil { started.append(failure.offer) } else { failed.append(failure) }
        }
        work = .done
    }

    private func plan(_ offer: ReminderOffer) -> NewMessagePlan {
        let asked = Asked(invoice: offer.id, steps: offer.steps), id = ids[asked] ?? UUID()
        ids[asked] = id
        return NewMessagePlan(id: id, estimate_id: offer.id, time_zone: TimeZone.current.identifier, steps: offer.steps, replaces: offer.replaces)
    }

    /// The day of the first message, once something has started.
    var firstDay: String? { started.flatMap(\.steps).map(\.send_on).min() }
}

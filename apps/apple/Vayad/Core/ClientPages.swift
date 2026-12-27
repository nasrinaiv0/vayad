import Foundation
import Observation

/// The client list: a search that waits for a pause in typing, and more rows as the person scrolls.
@MainActor @Observable
final class ClientList {
    private(set) var state = LoadState<[Contact]>.loading
    private(set) var hasMore = false
    private(set) var loadingMore = false
    private var page = 0
    @ObservationIgnored private var asked = UUID()

    /// Rows that are already there stay until the new ones arrive.
    func load(matching words: String, _ service: AccountService, _ grant: AccountService.Grant) async {
        let request = UUID()
        asked = request
        if case .failed = state { state = .loading }
        do {
            let found = try await service.contacts(matching: words, grant: grant)
            guard !Task.isCancelled, asked == request else { return }
            (page, hasMore, state) = (0, found.hasMore, found.contacts.isEmpty ? .empty : .ready(found.contacts))
        } catch {
            guard !Task.isCancelled, asked == request else { return }
            state = .failed(String(localized: "Your client directory could not be loaded."))
        }
    }

    /// A page that fails leaves the button in place, so another tap tries again.
    func more(matching words: String, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard hasMore, !loadingMore, case .ready(let rows) = state else { return }
        let request = asked
        loadingMore = true
        defer { loadingMore = false }
        guard let found = try? await service.contacts(matching: words, page: page + 1, grant: grant),
              !Task.isCancelled, asked == request else { return }
        let known = Set(rows.map(\.id))
        page += 1
        hasMore = found.hasMore
        state = .ready(rows + found.contacts.filter { !known.contains($0.id) })
    }

    /// The one client Siri meant. Nil when there is none, or more than one that could be meant.
    static func match(_ name: String, in rows: [Contact]) -> Contact? {
        let named = rows.filter { $0.name.localizedStandardContains(name) }
        let exact = named.filter { $0.name.compare(name, options: [.caseInsensitive, .diacriticInsensitive]) == .orderedSame }
        return exact.count == 1 ? exact.first : named.count == 1 ? named.first : nil
    }
}

/// One client's page: who they are, how to reach them, and with Premium their money and history.
@MainActor @Observable
final class ClientPage {
    enum Shape: Equatable, Sendable { case loading, ready, missing, failed }
    private(set) var shape = Shape.loading
    private(set) var card: ClientCard
    /// Nil on a Free account, and while the service does not keep whole drafts yet.
    private(set) var profile: ClientProfile?
    /// The phone and the other apps are known. Before that, saving would clear them.
    private(set) var knowsWays = false
    /// The look of the business, which this client's invoices follow until they have a design of their own.
    private(set) var usual = ClientDesign()

    init(id: UUID, name: String) { card = ClientCard(id: id, name: name) }

    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        async let ways = try? service.card(card.id, grant: grant)
        async let look = try? (service.businessProfile(grant))?.look ?? ClientDesign()
        do {
            let history = try await history(service, grant)
            if let look = await look, !Task.isCancelled { usual = look }
            show(history, ways: await ways)
        } catch {
            _ = await (ways, look)
            guard !Task.isCancelled else { return }
            if (error as? APIError)?.status == 404 { shape = .missing } else if shape != .ready { shape = .failed }
        }
    }

    /// A contact on this device. It has no history.
    func show(device card: ClientCard?) {
        guard let card else { return shape = .missing }
        self.card = card
        (knowsWays, profile, shape) = (true, nil, .ready)
    }

    /// The service answers every change with the whole page, so nothing is worked out here.
    func show(_ history: ClientProfile) { profile = history }
    func show(saved card: ClientCard) { self.card = card }

    private func show(_ history: ClientProfile?, ways: ClientCard?) {
        guard !Task.isCancelled else { return }
        if let ways {
            card = ways
            knowsWays = true
        } else if let history {
            card.name = history.name
            card.email = history.email
        } else {
            return shape = shape == .ready ? .ready : .failed
        }
        profile = history
        shape = .ready
    }

    /// Nil when whole drafts are not switched on. The person still sees who the client is.
    private func history(_ service: AccountService, _ grant: AccountService.Grant) async throws -> ClientProfile? {
        do { return try await service.client(card.id, grant: grant) } catch {
            guard (error as? APIError)?.status == 503, let now = try? await service.capabilities(grant), !now.completeDrafts else { throw error }
            return nil
        }
    }
}

/// Money the person says they received, from the first tap to the service's answer.
@MainActor @Observable
final class PaymentForm {
    enum Problem: Equatable, Sendable { case changed, invalid, tooMuch, unknown }
    let estimate: ClientProfile.Estimate
    var amount: String
    var day = Date()
    private(set) var busy = false
    private(set) var problem: Problem?
    /// Why the service refused, in its own words, with what to do next.
    private(set) var refusal: String?
    /// Sent, but the answer got lost. The same payment is sent again, so it never counts twice.
    private(set) var unsettled: ReceivedPayment?

    init(_ estimate: ClientProfile.Estimate) {
        self.estimate = estimate
        amount = estimate.balance
    }

    /// The client's page after the payment and the number to undo it with, or nil when it was not recorded for sure.
    func send(for client: UUID, _ service: AccountService, _ grant: AccountService.Grant) async -> (ClientProfile, UUID)? {
        guard !busy else { return nil }
        let payment = unsettled ?? ReceivedPayment(estimate_id: estimate.id, amount: amount, paid_on: Dates.today(day))
        let digits = Money.minorDigits[estimate.currency] ?? 2
        guard let value = Money.decimal(string: payment.amount, digits: digits), value > 0 else {
            problem = .invalid
            return nil
        }
        // The service refuses this too. Here the person learns it before anything is sent, with the amount that is left.
        if unsettled == nil, let left = Money.decimal(string: estimate.balance, digits: digits), value > left {
            problem = .tooMuch
            return nil
        }
        busy = true
        problem = nil
        refusal = nil
        defer { busy = false }
        do {
            let page = try await service.record(payment, for: client, grant: grant)
            unsettled = nil
            return (page, payment.id)
        } catch {
            let status = (error as? APIError)?.status ?? 0
            problem = status == 409 ? .changed : status == 422 ? .invalid : .unknown
            if status == 409, case .server(_, let words?) = error as? APIError {
                refusal = String(localized: "\(words.hasSuffix(".") ? String(words.dropLast()) : words). Close this and check the invoice.")
            }
            // A clear refusal recorded nothing. Anything else may have reached the service.
            unsettled = (400..<500).contains(status) ? nil : payment
            return nil
        }
    }
}

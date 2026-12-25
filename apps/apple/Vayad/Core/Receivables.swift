import Foundation
import Observation
#if canImport(WidgetKit)
import WidgetKit
#endif

/// What clients owe, added up by the Vayad service. Each currency stands alone.
struct Receivables: Decodable, Equatable, Sendable {
    struct Amount: Decodable, Equatable, Sendable {
        let currency: String
        let due: String
        let overdue: String
        let due_count: Int
        let overdue_count: Int
    }
    struct Client: Decodable, Equatable, Sendable {
        /// Nil for a name that is not in the directory.
        let id: UUID?
        let name: String?
        let currency: String
        let due: String
        let overdue: String
        var isLate: Bool { overdue != Money.zero(currency: currency) }
    }
    let money: [Amount]
    let clients: [Client]
}

/// Loads the figures for Home, and keeps the widget file in step with them.
@MainActor @Observable
final class OwedStore {
    private static let amountsKey = "vayad.widgetAmounts"
    private(set) var state: LoadState<Receivables> = .loading
    /// Off until the person turns it on in Settings. Off means the amounts are not in the widget file at all.
    var showsAmounts: Bool {
        didSet {
            defaults.set(showsAmounts, forKey: Self.amountsKey)
            if case .ready(let report) = state { publish(report) } else { hideAmounts() }
        }
    }
    @ObservationIgnored private var session = UUID()
    private let file: OwedFile
    private let defaults: UserDefaults
    private let fetch: @Sendable (AccountService.Grant) async throws -> Data

    init(file: OwedFile = .shared, defaults: UserDefaults = .standard,
         fetch: @escaping @Sendable (AccountService.Grant) async throws -> Data = {
             try await AccountService.workspace("/api/v1/personal/receivables?today=" + Dates.today(), grant: $0)
         }) {
        self.file = file
        self.defaults = defaults
        self.fetch = fetch
        showsAmounts = defaults.bool(forKey: Self.amountsKey)
    }

    func load(_ grant: AccountService.Grant, premium: Bool) async {
        guard premium else {
            state = .empty
            save(OwedSnapshot(premium: false, due: 0, overdue: 0, amounts: nil, savedAt: Date()))
            return
        }
        let asked = session
        do {
            let report = try JSONDecoder().decode(Receivables.self, from: await fetch(grant))
            guard session == asked, !Task.isCancelled else { return }
            state = .ready(report)
            publish(report)
        } catch {
            guard session == asked, !Task.isCancelled else { return }
            if case .ready = state { return }
            state = .failed("What you're owed isn't available right now.")
        }
    }

    /// The account locked. The widget keeps its last figures, and a late reply is ignored.
    func close() {
        session = UUID()
        state = .loading
    }

    /// Signed out. Nothing about this account stays on the device's widgets.
    func forget() {
        close()
        defaults.removeObject(forKey: Self.amountsKey)
        showsAmounts = false
        file.erase()
        reload()
    }

    private func publish(_ report: Receivables) {
        func shown(_ amount: String, _ count: Int, _ currency: String) -> String? {
            count > 0 ? Money.format(string: amount, currency: currency) : nil
        }
        save(OwedSnapshot(premium: true, due: report.money.map(\.due_count).reduce(0, +),
                          overdue: report.money.map(\.overdue_count).reduce(0, +),
                          amounts: showsAmounts ? report.money.map {
                              .init(currency: $0.currency, due: shown($0.due, $0.due_count, $0.currency),
                                    overdue: shown($0.overdue, $0.overdue_count, $0.currency))
                          } : nil, savedAt: Date()))
    }

    private func hideAmounts() {
        guard !showsAmounts, var saved = file.read(), saved.amounts != nil else { return }
        saved.amounts = nil
        save(saved)
    }

    private func save(_ snapshot: OwedSnapshot) {
        file.write(snapshot)
        reload()
    }

    private func reload() {
        #if os(iOS)
        WidgetCenter.shared.reloadAllTimelines()
        #endif
    }
}

/// What Siri says. Nil means the answer is only on screen, after Face ID.
enum OwedAnswer {
    static func spoken(_ saved: OwedSnapshot?, now: Date = Date(), calendar: Calendar = .current) -> String? {
        guard let saved, saved.premium, let amounts = saved.amounts, calendar.isDate(saved.savedAt, inSameDayAs: now) else { return nil }
        func list(_ values: [String]) -> String { values.formatted(.list(type: .and).locale(Locale(identifier: "en_US"))) }
        let late = amounts.compactMap(\.overdue), waiting = amounts.compactMap(\.due)
        let parts = [late.isEmpty ? nil : "Overdue: \(list(late)).", waiting.isEmpty ? nil : "Due: \(list(waiting))."].compactMap { $0 }
        return parts.isEmpty ? "Nobody owes you right now." : parts.joined(separator: " ")
    }
}

/// One client's page from the service. Money the person recorded, never a confirmed payment.
struct ClientProfile: Decodable, Equatable, Sendable {
    struct Amount: Decodable, Equatable, Sendable {
        let currency: String
        let collected: String
        let due: String
        let overdue: String
    }
    struct Estimate: Decodable, Equatable, Identifiable, Sendable {
        enum State: String, Decodable, Sendable { case due, partly_paid, overdue, paid, archived, nothing_to_pay }
        let id: UUID
        let number: String?
        let due_date: String
        let currency: String
        let total: String
        let balance: String
        let state: State
        /// What is left while it is open, and the full amount after that.
        var shown: String { [.due, .partly_paid, .overdue].contains(state) ? balance : total }
    }
    struct Event: Decodable, Equatable, Sendable {
        enum Kind: String, Decodable, Sendable { case saved, updated, payment, reminder }
        let kind: Kind
        let at: String
        let label: String
        let currency: String?
        let amount: String?
    }
    let id: UUID
    let name: String
    let email: String
    let money: [Amount]
    let estimate_count: Int
    let estimates: [Estimate]
    let activity: [Event]

    static func decode(_ data: Data) throws -> ClientProfile { try JSONDecoder().decode(ClientProfile.self, from: data) }

    static func load(_ id: UUID, grant: AccountService.Grant) async throws -> ClientProfile {
        let path = "/api/v1/personal/clients/\(id.uuidString.lowercased())?today=\(Dates.today())"
        let profile = try decode(await AccountService.workspace(path, grant: grant))
        guard profile.id == id else { throw APIError.decoding }
        return profile
    }
}

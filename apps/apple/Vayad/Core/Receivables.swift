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
            state = .failed(String(localized: "What you're owed isn't available right now."))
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
        // The words between the amounts are in the language of the sentence, whatever the device speaks.
        let language = Locale(identifier: Bundle.main.preferredLocalizations.first ?? "en")
        func list(_ values: [String]) -> String { values.formatted(.list(type: .and).locale(language)) }
        let late = amounts.compactMap(\.overdue), waiting = amounts.compactMap(\.due)
        let parts = [late.isEmpty ? nil : String(localized: "Overdue: \(list(late))."), waiting.isEmpty ? nil : String(localized: "Due: \(list(waiting)).")].compactMap { $0 }
        return parts.isEmpty ? String(localized: "Nobody owes you right now.") : parts.joined(separator: " ")
    }
}

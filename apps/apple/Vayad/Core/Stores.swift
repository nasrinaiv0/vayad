import Foundation
import Observation

enum LoadState<Value> {
    case loading
    case empty
    case failed(String)
    case ready(Value)
}

/// Shared workspace read model (fictional demo data when the service enables fixtures).
@MainActor @Observable
final class WorkspaceStore {
    private(set) var state: LoadState<DemoWorkspace> = .loading
    private(set) var capabilities: Capabilities?
    private let api: APIClient

    init(api: APIClient = .live) { self.api = api }

    func load() async {
        state = .loading
        do {
            let caps: Capabilities = try await api.get("/api/v1/capabilities")
            capabilities = caps
            guard caps.demoFixtures else { state = .empty; return }
            state = .ready(try await api.get("/api/v1/demo/workspace"))
        } catch APIError.notFound {
            state = .empty
        } catch {
            state = .failed(error.localizedDescription)
        }
    }

    var workspace: DemoWorkspace? {
        if case .ready(let value) = state { return value }
        return nil
    }
}

struct DraftLine: Identifiable, Codable, Hashable {
    var id = UUID()
    var description = ""
    var quantity = "1"
    var unit = ""
    var unitPrice = "0.00"
    var discountPercent = "0"
    var taxPercent = "0"
}

enum DraftDefaults {
    static let currencyKey = "vayad.homeCurrency"
    static let termsKey = "vayad.paymentTermsDays"
    static let currencies = ["PHP", "USD", "EUR"]
    static let terms = [7, 14, 30, 60]

    static func read() -> (currency: String, termsDays: Int) {
        let currency = UserDefaults.standard.string(forKey: currencyKey) ?? "PHP"
        let days = UserDefaults.standard.integer(forKey: termsKey)
        return (currencies.contains(currency) ? currency : "PHP", terms.contains(days) ? days : 30)
    }
}

/// The draft being edited. Persisted on this device only; totals always come from the API.
@MainActor @Observable
final class DraftStore {
    var currency: String { didSet { changed() } }
    var clientName = "" { didSet { changed() } }
    var issueDate = Date() { didSet { changed() } }
    var termsDays: Int { didSet { changed() } }
    var lines: [DraftLine] = [DraftLine()] { didSet { changed() } }
    private(set) var totals: LoadState<InvoiceTotals> = .loading
    private var task: Task<Void, Never>?
    private let api: APIClient

    init(api: APIClient = .live) {
        let defaults = DraftDefaults.read()
        currency = defaults.currency
        termsDays = defaults.termsDays
        self.api = api
        changed()
    }

    var dueDate: Date { Calendar.current.date(byAdding: .day, value: termsDays, to: issueDate) ?? issueDate }

    func reset() {
        let defaults = DraftDefaults.read()
        currency = defaults.currency
        clientName = ""
        issueDate = Date()
        termsDays = defaults.termsDays
        lines = [DraftLine()]
    }

    /// Debounced, cancellable recalculation by the Python service (stale results are discarded).
    private func changed() {
        task?.cancel()
        totals = .loading
        let body = DraftInput(currency: currency, items: lines.enumerated().map { index, line in
            DraftLineInput(description: line.description.isEmpty ? "Item \(index + 1)" : line.description,
                           quantity: line.quantity, unit: line.unit, unit_price: line.unitPrice,
                           discount_percent: line.discountPercent.isEmpty ? "0" : line.discountPercent,
                           tax_percent: line.taxPercent.isEmpty ? "0" : line.taxPercent)
        })
        task = Task { [api] in
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            do {
                let result: InvoiceTotals = try await api.post("/api/v1/draft/invoice-totals", body: body)
                guard !Task.isCancelled else { return }
                self.totals = .ready(result)
            } catch {
                guard !Task.isCancelled else { return }
                self.totals = .failed(error.localizedDescription)
            }
        }
    }
}

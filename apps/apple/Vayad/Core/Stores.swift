import Foundation
import Observation

enum LoadState<Value> {
    case loading
    case empty
    case failed(String)
    case ready(Value)
}

struct DraftLine: Identifiable, Codable, Hashable {
    var id = UUID()
    var description = ""
    var quantity = "1"
    var unit = ""
    var unitPrice = "0.00"
    var discountPercent = "0"
    var taxPercent = "0"

    static func empty(currency: String) -> DraftLine {
        DraftLine(unitPrice:Money.zero(currency:currency))
    }
}

enum DraftDefaults {
    static let currencyKey = "vayad.homeCurrency"
    static let termsKey = "vayad.paymentTermsDays"
    static let currencies = LocalCurrency.available.map(\.code)
    static let terms = [7, 14, 30, 60]

    static func read() -> (currency: String, termsDays: Int) {
        let currency = UserDefaults.standard.string(forKey: currencyKey) ?? "PHP"
        let days = UserDefaults.standard.integer(forKey: termsKey)
        return (currencies.contains(currency) ? currency : "PHP", terms.contains(days) ? days : 30)
    }
}

/// A file exporter can outlive its SwiftUI window. The system may ask for
/// bytes on a background queue, so the last check must be safe off MainActor.
final class DraftExportPermit: @unchecked Sendable {
    private let lock = NSLock()
    private var active = true
    private var expiresAt: Date

    init(expiresAt: Date) { self.expiresAt = expiresAt }
    private var current: Bool { active && Date() < expiresAt }
    var isValid: Bool { lock.withLock { current } }
    /// Follows a renewed sign-in. False for a permit that has already ended: that one never works again.
    fileprivate func extend(to date: Date) -> Bool {
        lock.withLock {
            guard current else { return false }
            expiresAt = date
            return true
        }
    }
    fileprivate func revoke() { lock.withLock { active = false } }

    func whileValid<T>(_ copy: () -> T) throws -> T {
        try lock.withLock {
            guard current else { throw CocoaError(.userCancelled) }
            return copy()
        }
    }
}

/// The active draft belongs to the in-memory account. Totals always come from the API.
@MainActor @Observable
final class DraftStore {
    var currency: String {
        didSet {
            guard oldValue != currency else { return }
            // A currency change never converts or rounds a non-zero price.
            // Leave an unrepresentable amount intact for the API to explain.
            lines = lines.map { original in
                var line = original
                line.unitPrice = Money.price(original.unitPrice, currency:currency)
                return line
            }
        }
    }
    var senderName = "" { didSet { invalidateExport() } }
    var logo: InvoiceLogo? { didSet { invalidateExport() } }
    /// Chats live and end with this account's draft.
    let chats: ChatStore
    /// Every invoice carries a logo, or the business's or person's name when there is none.
    var hasMark: Bool { logo != nil || !senderName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
    private(set) var exportPermit: DraftExportPermit
    private var ended = false
    var clientName = "" { didSet { changed() } }
    var issueDate = Date() { didSet { changed() } }
    var termsDays: Int { didSet { changed() } }
    var lines: [DraftLine] { didSet { changed() } }
    private(set) var totals: LoadState<InvoiceTotals> = .loading
    private var task: Task<Void, Never>?
    private var grant: AccountService.Grant
    var owner: UUID { grant.user.id }

    init(grant: AccountService.Grant, chats: ChatStore? = nil) {
        self.chats = chats ?? ChatStore()
        let defaults = DraftDefaults.read()
        currency = defaults.currency
        termsDays = defaults.termsDays
        lines = [.empty(currency:defaults.currency)]
        self.grant = grant
        exportPermit = DraftExportPermit(expiresAt:grant.expiresAt)
        changed()
    }

    var dueDate: Date { Calendar.current.date(byAdding: .day, value: termsDays, to: issueDate) ?? issueDate }

    func reset() {
        let defaults = DraftDefaults.read()
        currency = defaults.currency
        clientName = ""
        issueDate = Date()
        termsDays = defaults.termsDays
        lines = [.empty(currency:defaults.currency)]
    }

    var isBlank: Bool {
        guard let first = lines.first, lines.count == 1 else { return false }
        return clientName.isEmpty && first.description.isEmpty && first.unit.isEmpty &&
            first.quantity == "1" && Money.decimal(string:first.unitPrice, digits:4) == 0 && first.discountPercent == "0" &&
            first.taxPercent == "0" && Calendar.current.isDateInToday(issueDate)
    }

    /// The session locked. Nothing leaves this draft until the same person opens it again.
    func suspend() {
        exportPermit.revoke()
        task?.cancel()
    }

    func renew(_ renewed: AccountService.Grant) {
        guard !ended, renewed.user.id == owner else { return }
        grant = renewed
        if !exportPermit.extend(to:renewed.expiresAt) { changed() }
    }

    func cancel() {
        ended = true
        exportPermit.revoke()
        task?.cancel()
    }

    private func invalidateExport() {
        guard !ended else { return }
        exportPermit.revoke()
        exportPermit = DraftExportPermit(expiresAt:grant.expiresAt)
    }

    var exceedsSavedPriceLimit: Bool {
        input.items.contains { $0.unit_price.prefix(while: { $0 != "." }).count > 7 }
    }

    var input: DraftInput {
        DraftInput(currency: currency, items: lines.enumerated().map { index, line in
            DraftLineInput(description: line.description.isEmpty ? "Item \(index + 1)" : line.description,
                           quantity: line.quantity, unit: line.unit, unit_price: Money.price(line.unitPrice, currency:currency),
                           discount_percent: line.discountPercent.isEmpty ? "0" : line.discountPercent,
                           tax_percent: line.taxPercent.isEmpty ? "0" : line.taxPercent)
        })
    }

    /// Debounced, cancellable recalculation by the Python service (stale results are discarded).
    private func changed() {
        guard !ended else { return }
        invalidateExport()
        task?.cancel()
        totals = .loading
        let body = input
        task = Task { [grant] in
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            do {
                let data = try await AccountService.workspace("/api/v1/draft/invoice-totals", grant:grant,
                                                               body:JSONEncoder().encode(body))
                let decoder = JSONDecoder()
                decoder.keyDecodingStrategy = .convertFromSnakeCase
                let result = try decoder.decode(InvoiceTotals.self, from:data)
                guard !Task.isCancelled else { return }
                guard result.matches(currency:body.currency, lineCount:body.items.count) else { throw APIError.decoding }
                self.totals = .ready(result)
            } catch {
                guard !Task.isCancelled else { return }
                self.totals = .failed(error.localizedDescription)
            }
        }
    }
}

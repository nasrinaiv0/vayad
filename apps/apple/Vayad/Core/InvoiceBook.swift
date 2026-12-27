import Foundation
import Observation

/// What a list says about one invoice: who has to pay, how much is left and when. The service works out the amounts
/// and the state. An amount that isn't known yet is nil.
struct InvoiceLine: Hashable, Sendable {
    let number: String
    let client: String
    let issued: String
    let due: String
    let currency: String
    let total: String?
    let balance: String?
    let state: ClientProfile.Estimate.State

    /// When the money is due, seen from today. An invoice nobody waits for shows its own date.
    func when(_ today: String = Dates.today()) -> String {
        guard state.isOpen, let day = Dates.day(due), let now = Dates.day(today) else { return Dates.long(issued) }
        let days = Int((day.timeIntervalSince(now) / 86_400).rounded())
        switch days {
        case ..<(-1): return String(localized: "\(-days) days late")
        case -1: return String(localized: "1 day late")
        case 0: return String(localized: "Due today")
        case 1: return String(localized: "Due tomorrow")
        // Further away a date says more than a count.
        case 2...60: return String(localized: "Due in \(days) days")
        default: return String(localized: "Due \(Dates.long(due))")
        }
    }

    /// The whole amount, or what is left once a part is paid.
    var amount: String? {
        guard let total, let balance else { return nil }
        guard state.isOpen, balance != total else { return Money.format(string: total, currency: currency) }
        return String(localized: "\(Money.format(string: balance, currency: currency)) left")
    }
}

extension ClientProfile.Estimate.State {
    /// Something is left to pay.
    var isOpen: Bool { [.due, .partly_paid, .overdue].contains(self) }
}

/// One saved invoice. `id` is its newest save, the one to open. `root_id` stays the same however often it is saved.
struct ListedInvoice: Decodable, Identifiable, Hashable, Sendable {
    let id: UUID
    let root_id: UUID
    let number: String?
    /// Nil when the name on the invoice is not in the client list.
    let client_id: UUID?
    let client_name: String
    let issue_date: String
    let due_date: String
    let currency: String
    let total: String
    let balance: String
    let state: ClientProfile.Estimate.State
    let saved_at: String

    var line: InvoiceLine {
        InvoiceLine(number: number?.trimmed ?? "", client: client_name.trimmed, issued: issue_date, due: due_date, currency: currency,
                    total: total, balance: balance, state: state)
    }
    /// The same invoice for a payment and for reminders.
    var estimate: ClientProfile.Estimate {
        .init(id: id, root_id: root_id, number: number, issue_date: issue_date, due_date: due_date, currency: currency, total: total, balance: balance, state: state)
    }
    fileprivate var isReadable: Bool {
        Dates.day(issue_date) != nil && Dates.day(due_date) != nil && Money.minorDigits[currency] != nil
            && [total, balance].allSatisfy { Money.decimal(string: $0, digits: 4) != nil && !$0.hasPrefix("-") }
    }
}

/// The choices above the list. "Due" is everything that is still open, so what is late is part of it.
enum InvoiceChoice: String, CaseIterable, Identifiable, Sendable {
    case all, due, overdue, paid, archived
    var id: Self { self }

    var label: String {
        switch self {
        case .all: String(localized: "All")
        case .due: String(localized: "Due")
        case .overdue: String(localized: "Overdue")
        case .paid: String(localized: "Paid")
        case .archived: String(localized: "Archive")
        }
    }
}

struct InvoiceListPage: Decodable, Sendable {
    let invoices: [ListedInvoice]
    let next: UUID?
}

extension AccountService {
    /// 50 at a time, newest first. The service looks for the words in the client's name and the invoice number.
    func invoices(_ choice: InvoiceChoice, find words: String = "", after: UUID? = nil, grant: Grant) async throws -> InvoiceListPage {
        var query = ["today=" + Dates.today(), "state=" + (choice == .due ? "open" : choice.rawValue)]
        if !words.isEmpty { query.append("find=" + (words.addingPercentEncoding(withAllowedCharacters: .linkText) ?? "")) }
        if let after { query.append("after=" + after.uuidString.lowercased()) }
        let page: InvoiceListPage = try await vayad(.get, "/api/v1/personal/invoices?" + query.joined(separator: "&"), grant: grant)
        guard page.invoices.allSatisfy(\.isReadable) else { throw APIError.decoding }
        return page
    }

    /// Records from before Vayad kept whole invoices: a currency, quantities and prices. With `every`, all records of
    /// the account, for when whole invoices are switched off.
    func olderRecords(every: Bool, grant: Grant) async throws -> [SavedDraft] {
        let document = every ? ("", "") : (",document:invoice_draft_snapshots(draft_id)", "&document=is.null")
        let path = "/rest/v1/invoice_drafts?select=id,currency,created_at,items,archive:invoice_draft_archive(draft_id)" + document.0
            + "&owner_id=eq.\(grant.user.id.uuidString.lowercased())&archive=is.null" + document.1 + "&order=created_at.desc,id.desc&limit=50"
        return try await database(.get, path, grant: grant)
    }
}

/// The saved invoices of the account, for one choice and one search. Rows that were read before stay while they are
/// read again, so the list never blinks.
@MainActor @Observable
final class InvoiceBook {
    /// The last move to or from the archive, with a way back.
    struct Moved: Hashable {
        let invoice: ListedInvoice
        let toArchive: Bool

        var words: String {
            toArchive ? String(localized: "Invoice archived. Any planned reminders stop, and a repeating schedule goes on.") : String(localized: "Invoice restored.")
        }
    }
    private struct Read {
        var rows: [ListedInvoice]
        var next: UUID?
    }

    static let mostWords = 80
    private(set) var choice = InvoiceChoice.all
    private(set) var state = LoadState<[ListedInvoice]>.loading
    /// The last row of a page that has more behind it.
    private(set) var next: UUID?
    private(set) var isReading = false
    private(set) var isAdding = false
    /// A move or a deletion is on its way.
    private(set) var isBusy = false
    private(set) var moved: Moved?
    /// Records from before Vayad kept whole invoices.
    private(set) var older: [SavedDraft] = []
    /// What went wrong while the list itself stays readable.
    var message = ""
    var words = ""
    /// The first rows of each choice, for a quick way back to it.
    @ObservationIgnored private var kept: [InvoiceChoice: Read] = [:]
    @ObservationIgnored private var asked = UUID()
    /// The words that were last looked for.
    @ObservationIgnored private(set) var lastFind = ""

    var rows: [ListedInvoice] { if case .ready(let rows) = state { rows } else { [] } }
    /// What the service can look for: one line of printable text.
    var find: String {
        String(String.UnicodeScalarView(words.unicodeScalars.map { CharacterSet.controlCharacters.contains($0) ? " " : $0 })).trimmed.fitted(to: Self.mostWords)
    }
    /// The account has no invoice at all, so there is nothing to look for either.
    var isEmpty: Bool { choice == .all && find.isEmpty && next == nil && rows.isEmpty && isRead }
    var isRead: Bool { if case .ready = state { true } else { false } }

    // MARK: Reading

    /// Shows what is known of another choice at once. The view reads it again.
    func show(_ next: InvoiceChoice) {
        guard next != choice else { return }
        choice = next
        message = ""
        moved = nil
        // An answer to the last choice must not land under this one.
        asked = UUID()
        isAdding = false
        let known = find.isEmpty ? kept[next] : nil
        state = known.map { .ready($0.rows) } ?? .loading
        self.next = known?.next
    }

    /// An amount on Home leads to all of its invoices, whatever was looked for here before.
    func open(_ choice: InvoiceChoice) {
        words = ""
        show(choice)
    }

    /// Reads as many rows as are on the page.
    func load(_ service: AccountService, _ grant: AccountService.Grant) async {
        let request = UUID(), choice = choice, find = find, most = max(rows.count, 1)
        asked = request
        lastFind = find
        isReading = true
        isAdding = false
        defer { if asked == request { isReading = false } }
        if case .failed = state { state = .loading }
        do {
            var read = Read(rows: [], next: nil)
            repeat {
                let page = try await service.invoices(choice, find: find, after: read.next, grant: grant)
                read = Read(rows: Self.joined(read.rows, page.invoices), next: page.next)
            } while read.next != nil && read.rows.count < most
            guard asked == request, !Task.isCancelled else { return }
            keep(read, find)
            message = ""
        } catch {
            guard asked == request, !Task.isCancelled, !(error is CancellationError) else { return }
            if isRead { message = String(localized: "The list couldn’t be read again. Pull down to try once more.") }
            else { state = .failed(String(localized: "Your invoices couldn’t be loaded.")) }
        }
    }

    func more(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard let after = next, !isAdding, !isReading else { return }
        let request = UUID(), find = find
        asked = request
        isAdding = true
        do {
            let page = try await service.invoices(choice, find: find, after: after, grant: grant)
            guard asked == request, !Task.isCancelled else { return }
            keep(Read(rows: Self.joined(rows, page.invoices), next: page.next), find)
            message = ""
        } catch {
            guard asked == request else { return }
            // The last row was saved again or deleted meanwhile, so the place to go on from is gone.
            if (error as? APIError)?.status == 404 { return await load(service, grant) }
            if !Task.isCancelled { message = String(localized: "The next invoices couldn’t be loaded. Try again.") }
        }
        if asked == request { isAdding = false }
    }

    /// Nothing is said when these can't be read, unless they are all there is.
    func loadOlder(every: Bool, _ service: AccountService, _ grant: AccountService.Grant) async {
        do {
            let found = try await service.olderRecords(every: every, grant: grant)
            guard !Task.isCancelled else { return }
            older = found
            if every { state = .ready([]) }
        } catch {
            guard every, !Task.isCancelled, !isRead else { return }
            state = .failed(String(localized: "Your invoices couldn’t be loaded."))
        }
    }

    private func keep(_ read: Read, _ find: String) {
        state = .ready(read.rows)
        next = read.next
        if find.isEmpty { kept[choice] = read }
    }

    /// An invoice that is saved again moves to the top with a new id. Its root stays the same, so it is never listed twice.
    private static func joined(_ rows: [ListedInvoice], _ more: [ListedInvoice]) -> [ListedInvoice] {
        let known = Set(rows.map(\.root_id))
        return rows + more.filter { !known.contains($0.root_id) }
    }

    // MARK: Changes

    /// To the archive and back. The row leaves only after the service has said so.
    func move(_ invoice: ListedInvoice, _ service: AccountService, _ grant: AccountService.Grant) async {
        await put(invoice, toArchive: choice != .archived, undoing: false, service, grant)
    }

    func undo(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard let moved else { return }
        await put(moved.invoice, toArchive: !moved.toArchive, undoing: true, service, grant)
    }

    func forgetMove() { moved = nil }

    private func put(_ invoice: ListedInvoice, toArchive: Bool, undoing: Bool, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard !isBusy else { return }
        isBusy = true
        moved = nil
        message = ""
        do {
            try await service.moveDraft(id: invoice.id, to: toArchive ? .archived : .active, grant: grant)
            if !undoing {
                leave(invoice)
                moved = Moved(invoice: invoice, toArchive: toArchive)
            }
            isBusy = false
            await again(service, grant)
        } catch {
            isBusy = false
            await again(service, grant)
            // The move may have happened although its answer was lost.
            message = String(localized: "We couldn’t confirm the move. The list was read again, so check it first.")
        }
    }

    /// Deletes an invoice with its earlier versions, its payments and its schedules. True when the service confirmed it.
    func delete(_ invoice: ListedInvoice, _ service: AccountService, _ grant: AccountService.Grant) async -> Bool {
        guard !isBusy else { return false }
        isBusy = true
        moved = nil
        message = ""
        do {
            try await service.deleteDraft(invoice.id, grant: grant)
            leave(invoice)
            isBusy = false
            await again(service, grant)
            return true
        } catch {
            isBusy = false
            if [404, 409].contains((error as? APIError)?.status) {
                await again(service, grant)
                message = String(localized: "This invoice was changed or deleted somewhere else. Nothing was deleted here.")
            } else { message = String(localized: "Vayad couldn’t delete this invoice. Try again.") }
            return false
        }
    }

    /// Reads the list again after a change. The other choices are read when they are opened.
    func again(_ service: AccountService, _ grant: AccountService.Grant) async {
        kept = kept.filter { $0.key == choice }
        await load(service, grant)
    }

    private func leave(_ invoice: ListedInvoice) { state = .ready(rows.filter { $0.root_id != invoice.root_id }) }
}

@MainActor extension DraftStore {
    /// The open invoice as a list shows it. It is late the day after its due date.
    var line: InvoiceLine {
        let total = amounts?.total
        let isFree = total.flatMap { Money.decimal(string: $0, digits: 4) } == 0
        return InvoiceLine(number: printed.number.trimmed, client: clientName.trimmed, issued: form.issued, due: form.due, currency: currency,
                           total: total, balance: total, state: isFree ? .nothing_to_pay : Dates.today() > form.due ? .overdue : .due)
    }
}

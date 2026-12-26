import Foundation
import Observation

/// The saved drafts on the Invoices page. Searching and sorting work on what is loaded; "Load older drafts" adds more.
@MainActor @Observable
final class SavedDraftList {
    struct Row: Identifiable, Hashable {
        let draft: SavedDraft
        var summary: DraftSummary?
        var id: UUID { draft.id }
        var client: String { summary?.client?.trimmed ?? "" }
        var number: String { summary?.number?.trimmed ?? "" }
        /// The day it was saved.
        var day: String { Dates.saved(draft.created_at) }
        var amount: String? { summary?.total.map { Money.format(string: $0, currency: draft.currency) } }
        fileprivate var size: Decimal { summary?.total.flatMap { Money.decimal(string: $0, digits: 4) } ?? -1 }
    }
    enum Order: String, CaseIterable, Identifiable {
        case recent = "Most recent", amount = "Highest amount", due = "Due soonest"
        var id: Self { self }
    }
    enum Period: Int, CaseIterable, Identifiable {
        case all = 0, month = 30, quarter = 90
        var id: Self { self }
        var label: String { self == .all ? "All time" : self == .month ? "Last 30 days" : "Last 90 days" }
    }
    /// The last move, with a way back.
    struct Moved: Equatable {
        let row: Row
        let to: DraftFolder
        let place: Int
    }

    private(set) var folder = DraftFolder.active
    private(set) var state: LoadState<[Row]> = .loading
    private(set) var hasMore = false
    private(set) var busy = false
    private(set) var moved: Moved?
    /// What went wrong while the list itself stays readable.
    var message = ""
    var words = ""
    var order = Order.recent
    var period = Period.all
    var showsEarlier = false
    private var pages = 0
    private var request = UUID()

    var rows: [Row] { if case .ready(let rows) = state { rows } else { [] } }
    var hasEarlier: Bool { rows.contains { $0.draft.earlier } }
    var isFiltered: Bool { !words.trimmed.isEmpty || period != .all }

    var shown: [Row] {
        let from = period == .all ? "" : Dates.adding(1 - period.rawValue, to: Dates.today())
        let wanted = words.trimmed
        let kept = rows.filter { row in
            guard showsEarlier || folder == .archived || !row.draft.earlier, row.day >= from else { return false }
            return wanted.isEmpty || [row.client, row.number, row.amount ?? "", row.summary?.total ?? "", row.draft.currency]
                .contains { $0.range(of: wanted, options: [.caseInsensitive, .diacriticInsensitive]) != nil }
        }
        switch order {
        case .recent: return kept
        // Amounts in two currencies can't be compared, so each currency keeps its own order.
        case .amount: return kept.enumerated().sorted { one, other in
            let (a, b) = (one.element, other.element)
            if a.draft.currency != b.draft.currency { return a.draft.currency < b.draft.currency }
            return a.size == b.size ? one.offset < other.offset : a.size > b.size
        }.map(\.element)
        case .due: return kept.enumerated().sorted { one, other in
            let (a, b) = (one.element.summary?.due ?? "9", other.element.summary?.due ?? "9")
            return a == b ? one.offset < other.offset : a < b
        }.map(\.element)
        }
    }

    func clearFilters() {
        words = ""
        period = .all
    }

    // MARK: Loading

    func show(_ folder: DraftFolder, _ service: AccountService, _ grant: AccountService.Grant) async {
        self.folder = folder
        moved = nil
        message = ""
        state = .loading
        await load(service, grant)
    }

    /// Reads as many pages as were open. The rows on the page stay while it runs.
    func load(_ service: AccountService, _ grant: AccountService.Grant) async { await read(0..<max(1, pages), service, grant) }

    func loadOlder(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard hasMore, !busy else { return }
        await read(pages..<(pages + 1), service, grant)
    }

    private func read(_ wanted: Range<Int>, _ service: AccountService, _ grant: AccountService.Grant) async {
        let id = UUID(), folder = folder, before = wanted.lowerBound == 0 ? [] : rows
        request = id
        busy = true
        defer { if request == id { busy = false } }
        do {
            var found = before, more = false
            for page in wanted {
                let part = try await service.savedDrafts(folder, page: page, grant: grant)
                let summaries = try await service.summaries(of: part.drafts, grant: grant)
                let known = Set(found.map(\.id))
                found += part.drafts.filter { !known.contains($0.id) }.map { Row(draft: $0, summary: summaries[$0.id]) }
                more = part.hasMore
                guard more else { break }
            }
            guard request == id, !Task.isCancelled else { return }
            state = .ready(found)
            hasMore = more
            pages = wanted.upperBound
            message = ""
        } catch {
            guard request == id, !Task.isCancelled, !(error is CancellationError) else { return }
            if case .ready = state { message = error.localizedDescription } else { state = .failed(error.localizedDescription) }
        }
    }

    // MARK: Moving and deleting

    /// Moves one draft to the other folder. The row leaves only after the service confirmed it.
    func move(_ row: Row, _ service: AccountService, _ grant: AccountService.Grant) async {
        guard !busy, let place = rows.firstIndex(where: { $0.id == row.id }) else { return }
        let to: DraftFolder = folder == .active ? .archived : .active
        busy = true
        message = ""
        moved = nil
        do {
            try await service.moveDraft(id: row.id, to: to, grant: grant)
            state = .ready(rows.filter { $0.id != row.id })
            moved = Moved(row: row, to: to, place: place)
            busy = false
        } catch { await unsure(service, grant) }
    }

    /// Takes the last move back.
    func undo(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard !busy, let last = moved else { return }
        busy = true
        moved = nil
        do {
            try await service.moveDraft(id: last.row.id, to: last.to == .active ? .archived : .active, grant: grant)
            var back = rows
            if (folder == .active) == (last.to == .archived) { back.insert(last.row, at: min(last.place, back.count)) }
            state = .ready(back)
            busy = false
        } catch { await unsure(service, grant) }
    }

    func forgetMove() { moved = nil }

    /// The change may have arrived even when its answer was lost. The list shows what is true now.
    private func unsure(_ service: AccountService, _ grant: AccountService.Grant) async {
        busy = false
        await load(service, grant)
        message = "We couldn’t confirm the move. Check the refreshed folders."
    }

    /// Deletes a draft with its earlier revisions. This cannot be undone. True when the service confirmed it.
    func delete(_ row: Row, _ service: AccountService, _ grant: AccountService.Grant) async -> Bool {
        guard !busy else { return false }
        busy = true
        message = ""
        moved = nil
        do {
            try await service.deleteDraft(row.id, grant: grant)
            busy = false
            await load(service, grant)
            return true
        } catch {
            busy = false
            message = APIError.draftWords(error)
            return false
        }
    }
}

import Foundation

/// Saved drafts need Premium. The service checks that, whatever a screen shows.
extension AccountService {
    private static func path(_ id: UUID) -> String { "/api/v1/personal/drafts/" + id.uuidString.lowercased() }

    /// One page of the list, newest first.
    func savedDrafts(_ folder: DraftFolder, page: Int = 0, grant: Grant) async throws -> SavedDraftPage {
        let path = folder.listPath(owner: grant.user.id, offset: page * SavedDraftPage.size)
        let rows: [SavedDraft] = try await database(.get, path, grant: grant)
        let shown = Array(rows.prefix(SavedDraftPage.size))
        guard !shown.isEmpty else { return SavedDraftPage(drafts: [], hasMore: false) }
        async let complete = revisions("draft_id", of: shown, grant: grant)
        async let earlier = revisions("previous_draft_id", of: shown, grant: grant)
        let (whole, replaced) = try await (complete, earlier)
        let drafts = shown.map { draft in
            var draft = draft
            draft.complete = whole.contains(draft.id)
            draft.earlier = replaced.contains(draft.id)
            return draft
        }
        return SavedDraftPage(drafts: drafts, hasMore: rows.count > shown.count)
    }

    private func revisions(_ column: String, of drafts: [SavedDraft], grant: Grant) async throws -> Set<UUID> {
        let ids = drafts.map { $0.id.uuidString.lowercased() }.joined(separator: ",")
        let own = grant.user.id.uuidString.lowercased()
        let rows: [[String: UUID]] = try await database(
            .get, "/rest/v1/invoice_draft_snapshots?select=\(column)&owner_id=eq.\(own)&\(column)=in.(\(ids))", grant: grant)
        return Set(rows.compactMap { $0[column] })
    }

    /// Nil for a very old draft that holds prices only.
    func openDraft(_ id: UUID, grant: Grant) async throws -> OpenedDraft? {
        let answer: SavedCopy = try await vayad(.get, Self.path(id), grant: grant)
        return try answer.opened(id)
    }

    /// Saves a draft and returns it with the service's totals.
    func save(_ draft: DraftSave, grant: Grant) async throws -> OpenedDraft {
        let answer: SavedCopy = try await vayad(.post, Self.path(draft.id), grant: grant, body: draft)
        guard let saved = try answer.opened(draft.id) else { throw APIError.decoding }
        return saved
    }

    /// Only the latest revision can be deleted. This cannot be undone.
    func deleteDraft(_ id: UUID, grant: Grant) async throws { try await vayad(.delete, Self.path(id), grant: grant) }
}

extension APIError {
    /// What to say when a saved invoice could not be opened, saved or deleted.
    static func draftWords(_ error: any Error) -> String {
        // The service's own words when payments were recorded for an invoice and its currency changed.
        if case .server(422, "This invoice has recorded payments. Keep its currency, or remove the payments first."?)? = error as? APIError {
            return String(localized: "This invoice has recorded payments. Keep its currency, or remove the payments first.")
        }
        return switch (error as? APIError)?.status {
        case 401: String(localized: "Sign in again to open your invoices.")
        case 404: String(localized: "This invoice is no longer available.")
        case 409: String(localized: "There is a newer version of this invoice. Your changes are still on this device.")
        case 413: String(localized: "This invoice is too large to save. Use a smaller logo or less text, then try again.")
        case 422: String(localized: "Check the details, the prices and the items, then save again.")
        default: error.localizedDescription
        }
    }
}

/// The service's answer about one saved draft.
private struct SavedCopy: Decodable {
    struct Snapshot: Decodable {
        let version: Int
        let content: DraftContent
        let totals: Totals
    }
    struct Totals: Decodable {
        let currency: String
        let lines: [LineTotal]
        let subtotal, discount_total, taxable_total, tax_total, total, kind: String
    }
    let status: String
    let snapshot: Snapshot?
    let next_draft_id: UUID?

    func opened(_ id: UUID) throws -> OpenedDraft? {
        if status == "legacy" { return nil }
        guard status == "complete", let snapshot, snapshot.version == 1 else { throw APIError.decoding }
        let stored = snapshot.totals, items = snapshot.content.invoice.items
        let totals = InvoiceTotals(currency: stored.currency, lines: stored.lines, subtotal: stored.subtotal,
                                   discountTotal: stored.discount_total, taxableTotal: stored.taxable_total,
                                   taxTotal: stored.tax_total, total: stored.total, kind: stored.kind)
        guard totals.matches(currency: snapshot.content.invoice.currency, lineCount: items.count,
                             taxIncluded: items.map { $0.tax_inclusive == true }) else { throw APIError.decoding }
        return OpenedDraft(id: id, content: snapshot.content, totals: totals, next: next_draft_id)
    }
}

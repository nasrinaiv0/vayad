import Foundation

/// The saved revision that the open draft continues. Its words are kept, so an unchanged draft is never sent again.
struct SavedLink: Codable, Hashable, Sendable {
    let id: UUID
    let content: DraftContent
}

/// One save that the service hasn't confirmed yet. It is kept on the device before it goes out, so the same one can go
/// again after a lost connection, even when the app was closed. The service then knows it and saves it only once.
struct PendingDraft: Codable, Hashable, Sendable {
    let id: UUID
    let content: DraftContent
    /// The revision this one follows. Nil starts a new draft.
    let previous: UUID?

    init(_ content: DraftContent, after saved: SavedLink?) {
        id = UUID()
        self.content = content
        previous = saved?.id
    }
}

/// What the list shows about a saved draft, in the words and amounts that the service stored.
struct DraftSummary: Decodable, Hashable, Sendable {
    let draft_id: UUID
    let client: String?
    let number: String?
    let total: String?
    let due: String?
}

extension AccountService {
    private static func path(_ id: UUID) -> String { "/api/v1/personal/drafts/" + id.uuidString.lowercased() }

    private struct Request: Encodable {
        enum Key: String, CodingKey { case previous_draft_id }
        let save: PendingDraft

        func encode(to encoder: any Encoder) throws {
            try save.content.encode(to: encoder)
            var record = encoder.container(keyedBy: Key.self)
            try record.encodeIfPresent(save.previous?.uuidString.lowercased(), forKey: .previous_draft_id)
        }
    }
    private struct Confirmation: Decodable {
        struct Snapshot: Decodable { let version: Int, content: DraftContent }
        let status: String
        let snapshot: Snapshot
    }

    /// Returns once the service has confirmed the whole draft.
    func commit(_ save: PendingDraft, grant: Grant) async throws {
        let answer: Confirmation = try await vayad(.post, Self.path(save.id), grant: grant, body: Request(save: save))
        guard answer.status == "complete", answer.snapshot.version == 1,
              answer.snapshot.content.client_name == save.content.client_name else { throw APIError.decoding }
    }

    /// Follows a draft to its newest revision.
    func latestDraft(_ id: UUID, grant: Grant) async throws -> OpenedDraft {
        var seen: Set<UUID> = [], current = id
        while seen.count < 100, seen.insert(current).inserted {
            guard let opened = try await openDraft(current, grant: grant) else { break }
            guard let next = opened.next else { return opened }
            current = next
        }
        throw APIError.validation("Open a recent revision from Invoices.")
    }

    func summaries(of drafts: [SavedDraft], grant: Grant) async throws -> [UUID: DraftSummary] {
        guard !drafts.isEmpty else { return [:] }
        let ids = drafts.map { $0.id.uuidString.lowercased() }.joined(separator: ",")
        let columns = ["draft_id", "client:snapshot->content->>client_name", "number:snapshot->content->>draft_number",
                       "total:snapshot->totals->>total", "due:snapshot->content->invoice->>due_date"]
            .joined(separator: ",").replacingOccurrences(of: ">", with: "%3E")
        let path = "/rest/v1/invoice_draft_snapshots?select=\(columns)&owner_id=eq.\(grant.user.id.uuidString.lowercased())&draft_id=in.(\(ids))"
        let rows: [DraftSummary] = try await database(.get, path, grant: grant)
        return Dictionary(rows.map { ($0.draft_id, $0) }, uniquingKeysWith: { first, _ in first })
    }

    /// The only place that calculates. A refusal says which entry to check.
    func totals(currency: String, items: [DraftContent.Line], grant: Grant) async throws -> InvoiceTotals {
        struct Question: Encodable { let currency: String, items: [DraftContent.Line] }
        struct Answer: Decodable {
            let currency: String, lines: [LineTotal]
            let subtotal, discount_total, taxable_total, tax_total, total, kind: String
        }
        let answer: Answer
        do {
            answer = try await vayad(.post, "/api/v1/draft/invoice-totals", grant: grant, body: Question(currency: currency, items: items))
        } catch APIError.server(422, let words) {
            throw APIError.validation(words.flatMap { $0 == "Invalid draft input" ? nil : $0 } ?? "Check quantities, prices and percentages.")
        }
        let totals = InvoiceTotals(currency: answer.currency, lines: answer.lines, subtotal: answer.subtotal,
                                   discountTotal: answer.discount_total, taxableTotal: answer.taxable_total,
                                   taxTotal: answer.tax_total, total: answer.total, kind: answer.kind)
        guard totals.matches(currency: currency, lineCount: items.count, taxIncluded: items.map { $0.tax_inclusive == true })
        else { throw APIError.decoding }
        return totals
    }

    /// The page the client gets. The service draws it, so it is the same on every device.
    func draftPDF(_ content: DraftContent, grant: Grant) async throws -> Data {
        // An old draft can still name a design of the first collection.
        let old = content.presentation?.catalog_template, name = old?.id ?? DraftContent.standard
        guard name.wholeMatch(of: #/VAY-[0-9]{3}/#) != nil else { throw APIError.server(422) }
        let path = "/api/v1/templates/\(name)/draft.pdf?orientation=\((old?.orientation ?? .portrait).rawValue)", body = try Self.json(content)
        let reply = try await send(grant) { try Self.vayadRequest(.post, path, token: $0.access_token, body: body, accept: "application/pdf", wait: 30) }
        let end = String(decoding: reply.data.suffix(64), as: UTF8.self).trimmed
        guard reply.status == 200, reply.type == "application/pdf", reply.data.count <= 12 * 1024 * 1024,
              reply.data.starts(with: Data("%PDF-".utf8)), end.hasSuffix("%%EOF") else { throw APIError.decoding }
        return reply.data
    }
}

extension APIError {
    /// What to do when there is no PDF.
    static func pdfWords(_ error: any Error) -> String {
        switch (error as? APIError)?.status {
        case 401: String(localized: "Sign in again to see your PDF.")
        case 403: String(localized: "Your account can’t use this design. Choose the standard design and try again.")
        case 413: String(localized: "This invoice is too large for a PDF. Use fewer items or a smaller logo.")
        case 422: String(localized: "The PDF couldn’t be made with this text. Check what you typed and try again.")
        default: String(localized: "The PDF couldn’t be made. Check your connection and try again.")
        }
    }
}

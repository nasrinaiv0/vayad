import Foundation

/// A copy of someone's records that is too large for one answer is read in parts, as in the web app
/// (apps/web/src/lib/personalRecords.ts). Both copies hold the same things under the same names.
enum RecordParts {
    static let sections = ["drafts", "clients", "recurring_drafts", "recurring_runs", "privacy_requests", "business_profile", "recorded_payments",
                           "client_designs", "client_details", "archived_drafts", "mailboxes", "follow_ups", "message_plans",
                           "message_accounts", "message_agreements", "message_sends", "ai_reports", "terms_accepted", "account"]
    /// The largest file that is made on a device.
    static let most = 64 * 1024 * 1024
    /// The service gives this many records at a time.
    static let atOnce = 5

    struct Page: Decodable, Sendable {
        let version: Int
        let section: String
        let records: [JSONValue]
        let next_after: UUID?

        /// Whether this is the next page of what was asked, so the reading always ends.
        func follows(_ last: UUID?, in asked: String) -> Bool {
            guard version == 2, section == asked, records.count <= atOnce,
                  records.allSatisfy({ $0.object?["section"]?.text == asked }) else { return false }
            guard let next_after else { return true }
            return !records.isEmpty && last.map { $0.uuidString < next_after.uuidString } ?? true
        }
    }
}

extension AccountService {
    func recordsInParts(_ grant: Grant) async throws -> Data {
        var file: [String: JSONValue] = ["version": .number(2), "exported_at": .text(Date.now.ISO8601Format())]
        var bytes = 0
        for section in RecordParts.sections {
            var parts = [JSONValue](), last: UUID?
            repeat {
                let after = last.map { "?after=" + $0.uuidString.lowercased() } ?? ""
                let page: RecordParts.Page = try await vayad(.get, "/api/v1/personal/records/" + section + after, grant: grant)
                guard page.follows(last, in: section) else { throw APIError.decoding }
                bytes += try JSONEncoder().encode(page.records).count
                guard bytes <= RecordParts.most else { throw APIError.server(413) }
                // The later parts wrap each record.
                parts += page.records.map { $0.object?["record"] ?? $0 }
                last = page.next_after
            } while last != nil
            if section == "account" { file.merge(parts.first?.object ?? [:]) { mine, _ in mine } } else { file[section] = .list(parts) }
        }
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        return try encoder.encode(file)
    }
}

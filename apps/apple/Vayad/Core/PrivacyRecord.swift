import Foundation

enum PrivacyKind: String, CaseIterable, Identifiable, Decodable, Sendable {
    case access, rectification, erasure
    case deletion = "account_deletion"

    var id: String { rawValue }
    var title: String {
        switch self {
        case .access: String(localized: "Access my data")
        case .rectification: String(localized: "Correct my data")
        case .erasure: String(localized: "Erase or block my data")
        case .deletion: String(localized: "Delete my account")
        }
    }
}

enum PrivacyAction: Sendable {
    case history(deletionOnly: Bool)
    case submit(PrivacyKind)
    case cancel(UUID)
}

struct PrivacyRecord: Decodable, Sendable, Identifiable {
    enum Status: String, Decodable, Sendable {
        case received, completed, closed, cancelled, withdrawn
        case reviewing = "in_review"
        var title: String {
            switch self {
            case .received: String(localized: "Received")
            case .reviewing: String(localized: "In review")
            case .completed: String(localized: "Done")
            case .closed: String(localized: "Closed")
            case .cancelled: String(localized: "Cancelled")
            case .withdrawn: String(localized: "Withdrawn")
            }
        }
    }

    let id: UUID
    let requester_id: UUID
    let kind: PrivacyKind
    let status: Status
    let created_at: String
    var open: Bool { status == .received || status == .reviewing }
    var date: Date? {
        Self.moment(created_at)
    }

    /// The database writes up to six digits after the second, which not every version of iOS reads.
    static func moment(_ text: String) -> Date? {
        try? Date(text.replacingOccurrences(of: #"\.\d+"#, with: "", options: .regularExpression), strategy: .iso8601)
    }

    static func validate(_ data: Data, for action: PrivacyAction, owner: UUID) throws -> [Self] {
        let rows = try JSONDecoder().decode([Self].self, from: data)
        guard rows.count <= 30, Set(rows.map(\.id)).count == rows.count,
              rows.allSatisfy({ $0.requester_id == owner && $0.date != nil }) else { throw APIError.decoding }
        switch action {
        case .history(let deletionOnly):
            guard !deletionOnly || rows.allSatisfy({ $0.kind == .deletion }) else { throw APIError.decoding }
        case .submit(let kind):
            guard rows.count == 1, rows.first?.kind == kind, rows.first?.status == .received else {
                throw APIError.decoding
            }
        case .cancel(let id):
            guard rows.count == 1, rows.first?.id == id, rows.first?.status == .cancelled else {
                throw APIError.decoding
            }
        }
        return rows
    }
}

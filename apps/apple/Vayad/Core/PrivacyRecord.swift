import Foundation

enum PrivacyKind: String, CaseIterable, Identifiable, Decodable, Sendable {
    case access, rectification, erasure
    case deletion = "account_deletion"

    var id: String { rawValue }
    var title: String {
        switch self {
        case .access: "Access my data"
        case .rectification: "Correct my data"
        case .erasure: "Erase or restrict data"
        case .deletion: "Delete my account"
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
        case received, completed, closed, cancelled
        case reviewing = "in_review"
        var title: String { self == .reviewing ? "In review" : rawValue.capitalized }
    }

    let id: UUID
    let requester_id: UUID
    let kind: PrivacyKind
    let status: Status
    let created_at: String
    var open: Bool { status == .received || status == .reviewing }
    var date: Date? {
        (try? Date(created_at, strategy: .iso8601)) ??
            (try? Date(created_at, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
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

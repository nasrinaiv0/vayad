import Foundation

/// The name a person gave their account, and their other sign-ins. The web app keeps the name in the same place
/// (apps/web/src/features/settings/ProfilePanel.tsx).
extension AccountService {
    static let longestName = 80

    private struct SignedInPerson: Decodable {
        struct Metadata: Decodable { let display_name: String? }
        let id: UUID
        let user_metadata: Metadata?
    }
    private struct NameChange: Encodable {
        struct Metadata: Encodable { let display_name: String }
        let data: Metadata
    }

    func displayName(grant: Grant) async throws -> String {
        let reply = try await send(grant) { try databaseRequest(.get, "/auth/v1/user", token: $0.access_token) }
        return try Self.name(in: reply, of: grant)
    }

    /// Saves the name and answers with the one the account now has.
    func changeDisplayName(_ text: String, grant: Grant) async throws -> String {
        let body = try Self.json(NameChange(data: .init(display_name: String(text.trimmingCharacters(in: .whitespacesAndNewlines).prefix(Self.longestName)))))
        let reply = try await send(grant) { try databaseRequest(.put, "/auth/v1/user", token: $0.access_token, body: body) }
        return try Self.name(in: reply, of: grant)
    }

    /// Ends every other sign-in of this account. This device stays signed in.
    func signOutOtherDevices(grant: Grant) async throws {
        _ = try await send(grant) { try databaseRequest(.post, "/auth/v1/logout?scope=others", token: $0.access_token, body: Data("{}".utf8)) }
    }

    private static func name(in reply: Reply, of grant: Grant) throws -> String {
        let person: SignedInPerson = try reply.decoded()
        guard person.id == grant.user.id else { throw APIError.decoding }
        return person.user_metadata?.display_name ?? ""
    }
}

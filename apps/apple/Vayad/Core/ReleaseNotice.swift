import Foundation

struct ReleaseNotice: Decodable, Sendable {
    enum Platform: String, CaseIterable, Sendable { case ios, ipados, macos }
    enum Kind: String, Decodable, Sendable { case maintenance, update, info }
    let kind: Kind
    let revision: Int
    let message: String
}

extension AccountService {
    /// This optional, read-only RPC must never renew or close a session on refusal.
    func releaseNotice(_ grant: Grant, platform: ReleaseNotice.Platform, version: String) async -> ReleaseNotice? {
        guard grant.isCurrent, !Task.isCancelled, !version.isEmpty, version != "—" else { return nil }
        do {
            let body = try Self.json(["p_platform": platform.rawValue, "p_version": version])
            let request = try databaseRequest(.post, "/rest/v1/rpc/release_notice", token: grant.access_token, body: body)
            let notice: ReleaseNotice? = try await send(request).decoded()
            guard let notice, grant.isCurrent, !Task.isCancelled else { return nil }
            let text = notice.message.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !text.isEmpty, text.unicodeScalars.count <= 240 else { return nil }
            return ReleaseNotice(kind: notice.kind, revision: notice.revision, message: text)
        } catch { return nil }
    }
}

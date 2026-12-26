import Foundation
import Observation

extension AccountService {
    /// What an authenticator app needs once. The key and the link that holds it stay in memory and reach no log.
    struct NewAuthenticator: Sendable {
        let id: UUID
        let key: String
        let link: URL

        /// Nil for an answer that can't be used, so nobody is sent to another kind of link.
        init(_ data: Data) throws {
            struct Answer: Decodable {
                struct Codes: Decodable { let secret: String, uri: String }
                let id: UUID
                let totp: Codes
            }
            let answer = try JSONDecoder().decode(Answer.self, from: data)
            guard !answer.totp.secret.isEmpty, let link = URL(string: answer.totp.uri), link.scheme == "otpauth" else { throw APIError.decoding }
            (id, key, self.link) = (answer.id, answer.totp.secret, link)
        }
    }

    func startAuthenticator(_ grant: Grant) async throws -> NewAuthenticator {
        try NewAuthenticator(await request("/auth/v1/factors", grant: grant, body: ["factor_type": "totp", "issuer": "Vayad"]))
    }

    func removeAuthenticator(_ id: UUID, _ grant: Grant) async throws {
        _ = try await send(grant) { try databaseRequest(.delete, "/auth/v1/factors/" + id.uuidString.lowercased(), token: $0.access_token) }
    }
}

/// Two-factor authentication: the same steps and words as the web app (apps/web/src/features/settings/AccountMfa.tsx).
@MainActor @Observable final class AuthenticatorDesk {
    enum Phase: Equatable { case loading, failed, ready }
    struct Said: Equatable {
        let words: String
        var isProblem = false
    }

    private(set) var phase = Phase.loading
    private(set) var authenticators: [AccountService.Factor] = []
    private(set) var setup: AccountService.NewAuthenticator?
    private(set) var isBusy = false
    private(set) var said: Said?

    func load(_ account: NativeAccount) async {
        guard let grant = account.grant else { return }
        if phase == .failed { phase = .loading }
        do {
            let person = try await account.service.validate(grant).user
            guard !Task.isCancelled else { return }
            authenticators = (person.factors ?? []).filter { $0.factor_type == "totp" }
            phase = .ready
        } catch {
            // What was listed before still stands.
            if !Task.isCancelled, phase != .ready { phase = .failed }
        }
    }

    func start(_ account: NativeAccount) async {
        await change(account, refused: String(localized: "Setup didn’t start. Try again, or write to support.")) { grant in
            setup = try await account.service.startAuthenticator(grant)
            return nil
        }
    }

    func confirm(_ code: String, _ account: NativeAccount) async {
        guard let setup else { return }
        await change(account, refused: String(localized: "Could not verify that code. Check your authenticator and try again.")) { _ in
            try await account.confirm(.init(id: setup.id, factor_type: "totp", status: "unverified"), code: code)
            self.setup = nil
            return String(localized: "Authenticator added. You need it the next time you sign in.")
        }
    }

    /// Ends an open setup, or removes one from the list.
    func remove(_ id: UUID, _ account: NativeAccount) async {
        let wasOn = authenticators.contains { $0.id == id && $0.status == "verified" }
        await change(account, refused: String(localized: "Not removed. Sign in again, then retry.")) { grant in
            try await account.service.removeAuthenticator(id, grant)
            authenticators.removeAll { $0.id == id }
            setup = nil
            return wasOn ? String(localized: "Authenticator removed.") : String(localized: "Setup cancelled.")
        }
    }

    /// One change at a time. A refusal and a lost connection are different things to a person.
    private func change(_ account: NativeAccount, refused: String, _ act: (AccountService.Grant) async throws -> String?) async {
        guard !isBusy, let grant = account.grant else { return }
        isBusy = true
        said = nil
        defer { isBusy = false }
        do {
            let answer = try await act(grant)
            if setup == nil { await load(account) }
            said = answer.map { Said(words: $0) }
        } catch let error as APIError where error.status.map({ (400..<500).contains($0) }) == true || error == .decoding {
            said = Said(words: refused, isProblem: true)
        } catch {
            said = Said(words: String(localized: "Vayad couldn’t reach the sign-in service. Try again."), isProblem: true)
        }
    }
}

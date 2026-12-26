import Foundation

/// Which version of the terms a person agreed to by signing in, as in the web app (apps/web/src/lib/termsAcceptance.ts).
/// It is recorded only for someone who saw the sentence that says so.
@MainActor
enum TermsAcceptance {
    static let key = "vayad.terms.shown"
    private static var isStoring = false

    /// Call this when the sign-in screen shows the sentence. The person may leave for their email and come back.
    static func wereShown(version: String? = ReaderPage.bundled?["terms-of-service"]?.version, in defaults: UserDefaults = .standard) {
        if let version { defaults.set(version, forKey: key) }
    }

    /// Once, after a verified sign-in. When it can't be stored now, the next opening tries again.
    static func record(_ service: AccountService, _ grant: AccountService.Grant, from defaults: UserDefaults = .standard) async {
        guard !isStoring, let version = defaults.string(forKey: key) else { return }
        isStoring = true
        defer { isStoring = false }
        do {
            try await service.acceptTerms(version: version, grant: grant)
            defaults.removeObject(forKey: key)
        } catch { /* Offline, or no longer signed in. */ }
    }
}

extension AccountService {
    func acceptTerms(version: String, grant: Grant) async throws {
        try await database(.post, "/rest/v1/rpc/accept_terms", grant: grant, body: ["p_version": version, "p_platform": "ios"])
    }
}

extension NativeAccount {
    /// After the sign-in screen or the lock closed. Nothing happens unless this person saw the sentence and is signed in.
    func recordTerms() {
        guard let grant else { return }
        Task { [service] in await TermsAcceptance.record(service, grant) }
    }
}

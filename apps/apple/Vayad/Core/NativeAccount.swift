import Foundation
import LocalAuthentication
import Observation

struct LocalContact: Identifiable {
    let id = UUID()
    let name: String
    var email = ""
}

@MainActor @Observable
final class NativeAccount {
    private(set) var service: AccountService
    private(set) var connecting = false
    private(set) var premium = false
    var contacts = [LocalContact]()
    var setupOffered = false
    var shareNotice = ""
    private let slots: AccountSlots
    private let vault: any SessionVault
    let owed: OwedStore
    let notices: NoticeStore
    private let checks: SessionChecks
    /// True while the device holds this sign-in behind Face ID or the passcode.
    private(set) var staysSignedIn: Bool
    /// Set by the scene. A sign-in renews by itself only while the person has Vayad open.
    var foreground = true

    init(service: AccountService = AccountService(), vault: (any SessionVault)? = nil, slots: AccountSlots? = nil,
         checks: SessionChecks = .live, owed: OwedStore? = nil, notices: NoticeStore? = nil) {
        self.service = service
        #if os(iOS)
        let kept = vault ?? KeychainVault()
        #else
        let kept = vault ?? NoVault()
        #endif
        self.vault = kept
        self.slots = slots ?? AccountSlots()
        self.checks = checks
        self.owed = owed ?? OwedStore()
        self.notices = notices ?? NoticeStore()
        staysSignedIn = kept.holdsSession
    }

    /// A saved sign-in is waiting for Face ID, and no other sign-in has begun.
    var awaitsUnlock: Bool {
        staysSignedIn && grant == nil && pending == nil && awaitingPlan == nil && codeEmail == nil && !deletionOnly
    }
    private var checkedAt: Date?
    private var checking = false

    func recheckPlan() async {
        expireIfNeeded()
        let attempt = generation
        guard !checking, let current = grant, Date().timeIntervalSince(checkedAt ?? .distantPast) > 60 else { return }
        checking = true
        defer { checking = false }
        let paid: Bool
        do {
            paid = try await checks.subscribed(service, current)
        } catch {
            guard !Task.isCancelled, generation == attempt else { return }
            if let reason = error as? APIError, reason == .server(401) || reason == .server(403) {
                close(String(localized: "Your session needs verification. Sign in again."))
            }
            // A temporary failure must not end an open session or claim a Free slot.
            return
        }
        guard !Task.isCancelled, generation == attempt, grant != nil else { return }
        checkedAt = Date()
        guard slots.reserve(current.user.id, paid:paid) else {
            logout()
            message = String(localized: "This device already has a Free account. Sign in with the first account or remove it in Your account.")
            return
        }
        premium = paid
    }

    /// A cached plan never releases content. A refusal clears the cache so the screen follows it.
    func confirmShare() async throws {
        shareNotice = ""
        expireIfNeeded()
        let attempt = generation
        guard let current = grant else { throw APIError.server(401) }
        do {
            try await service.confirmPremium(current)
            guard generation == attempt, grant != nil else { throw APIError.server(401) }
        } catch {
            guard generation == attempt, grant != nil, !(error is CancellationError) else { throw error }
            if error as? APIError == .server(403) {
                shareNotice = String(localized: "Your access changed. Nothing was shared.")
                checkedAt = nil
                await recheckPlan()
            } else {
                shareNotice = String(localized: "We couldn’t confirm your access. Nothing was shared. Try again.")
            }
            throw error
        }
    }

    func removeFromDevice() {
        if let user = grant?.user { slots.remove(user.id) }
        logout()
    }


    func connect() async {
        guard !service.configured, !connecting else { return }
        connecting = true
        defer { connecting = false }
        if let resolved = try? await service.resolved() { service = resolved }
    }
    private var activeGrant: AccountService.Grant?
    var grant: AccountService.Grant? { activeGrant?.isCurrent == true ? activeGrant : nil }
    private(set) var draft: DraftStore?
    private var pending: AccountService.Grant?
    private var awaitingPlan: AccountService.Grant?
    private var expiry: Task<Void,Never>?
    /// One renewal serves the timer and every request that was refused meanwhile. The provider takes each token once.
    @ObservationIgnored private var renewing: (attempt: UUID, work: Task<Bool,Never>)?
    private(set) var codeEmail: String?
    private(set) var busy = false
    var message = ""
    var needsFactor: Bool { pending != nil }
    var needsPlan: Bool { awaitingPlan != nil }
    private var generation = UUID()
    private var appleLogin = AppleSignInAttempt()
    // Keep Apple's opaque identifier only in memory for this sign-in. A late
    // foreground response must never revoke a newer session, even for the same ID.
    struct AppleCredential: Sendable, Equatable {
        let identifier: String
        let attempt = UUID()
    }
    private(set) var appleCredential: AppleCredential?

    func beginAppleSignIn() -> AppleSignInAttempt.Request {
        message = ""
        return appleLogin.begin()
    }

    func cancelAppleSignIn(_ state: String) {
        appleLogin.cancel(state:state)
    }

    func completeAppleSignIn(state: String, identity: Data?, identifier: String) async {
        guard !busy, !deletionOnly, activeGrant == nil, awaitingPlan == nil,
              pending == nil, codeEmail == nil else { return }
        guard let body = appleLogin.consume(returnedState:state, identity:identity), !identifier.isEmpty else {
            message = String(localized: "Apple sign-in expired or didn’t finish. Try again.")
            return
        }
        appleCredential = AppleCredential(identifier:identifier)
        await authenticate("/auth/v1/token?grant_type=id_token", body:body)
    }

    func appleAuthorizationRevoked(matching expected: AppleCredential? = nil) {
        guard let appleCredential, expected == nil || expected == appleCredential else { return }
        logout()
        message = String(localized: "Apple access ended. Sign in again to continue.")
    }
    private(set) var deletionOnly = false
    var deletionGrant: AccountService.Grant? { deletionOnly && awaitingPlan?.isCurrent == true ? awaitingPlan : nil }

    // A suspended scene may resume before its timer. The gate also checks the
    // deadline directly, so it never reopens an expired account in that interval.
    func expireIfNeeded() {
        if let current = activeGrant ?? awaitingPlan ?? pending, !current.isCurrent {
            close(String(localized: "Your session has expired. Sign in again."))
        }
    }

    /// A saved sign-in renews shortly before it runs out, while Vayad is open. Everything else ends on time.
    private func watchExpiry(_ result: AccountService.Grant, attempt: UUID) {
        expiry?.cancel()
        let left = max(0, result.expiresAt.timeIntervalSinceNow)
        let early = left - min(300, left / 2)
        expiry = Task { [weak self] in
            do {
                try await Task.sleep(for:.seconds(early))
                while result.isCurrent {
                    if await self?.renewOnce(result, attempt:attempt) == true { return }
                    try await Task.sleep(for:.seconds(max(0.1, min(20, result.expiresAt.timeIntervalSinceNow))))
                }
            } catch { return }
            guard !Task.isCancelled, self?.generation == attempt else { return }
            self?.close(String(localized: "Your session has expired. Sign in again."))
        }
    }

    /// A verified deletion session gets no plan, account slot, draft or contact data.
    func startDeletion() {
        guard grant == nil, !busy else { return }
        logout()
        deletionOnly = true
    }

    func authenticate(_ path: String, body: [String:String]) async {
        guard !busy, grant == nil, awaitingPlan == nil, pending == nil || body["code"] != nil else { return }
        appleLogin = AppleSignInAttempt()
        if pending == nil && body["provider"] != "apple" { appleCredential = nil }
        let attempt = generation
        busy = true
        message = ""
        defer { if generation == attempt { busy = false } }
        do {
            let result: AccountService.Grant
            if let pending, let factor = pending.user.enrolled, let code = body["code"] {
                let verified = try await service.verify(code, factor:factor, grant:pending)
                result = try await service.validate(verified)
            } else {
                if path == "/auth/v1/otp", let email = body["email"] {
                    try await service.emailCode(email, existingOnly: deletionOnly)
                    if generation == attempt { codeEmail = email }
                    return
                }
                guard !deletionOnly || (path == "/auth/v1/verify" && codeEmail != nil) else { return }
                let requestedAt = Date()
                let data = try await service.request(path, body:body)
                guard generation == attempt else { return }
                let issued = try AccountService.Grant.issued(data, requestedAt:requestedAt)
                result = try await service.validate(issued)
                guard generation == attempt else { return }
                if let factor = result.user.enrolled {
                    pending = result
                    watchExpiry(result, attempt:attempt)
                    if factor.factor_type != "totp" { message = String(localized: "Complete this sign-in on the web.") }
                    return
                }
            }
            guard generation == attempt else { return }
            pending = nil
            codeEmail = nil
            let checked = bound(result, to:attempt)
            awaitingPlan = checked
            watchExpiry(checked, attempt:attempt)
            if !deletionOnly { await openWorkspace(checked, attempt:attempt) }
        } catch {
            if generation == attempt {
                if pending == nil { appleCredential = nil }
                message = String(localized: "Couldn’t sign in. Check your connection or try another sign-in method.")
            }
        }
    }

    func retryPlan() async {
        guard !deletionOnly, let result = awaitingPlan, !busy else { return }
        let attempt = generation
        busy = true
        message = ""
        defer { if generation == attempt { busy = false } }
        await openWorkspace(result, attempt:attempt)
    }

    private func openWorkspace(_ result: AccountService.Grant, attempt: UUID) async {
        do {
            let paid = try await checks.subscribed(service, result)
            guard generation == attempt, !Task.isCancelled else { return }
            try result.requireCurrent()
            guard slots.reserve(result.user.id, paid:paid) else {
                logout()
                message = paid ? String(localized: "Premium allows three accounts on this device. Remove an account first.")
                    : String(localized: "Free allows one account on this device. Sign in with the first account or remove it in Your account.")
                return
            }
            premium = paid
            checkedAt = Date()
            awaitingPlan = nil
            // After a lock the same person finds their draft again. Nobody else ever does.
            if let draft, draft.owner == result.user.id { draft.renew(result) } else { startFresh(result) }
            activeGrant = result
            keep(result)
        } catch {
            guard generation == attempt else { return }
            if let reason = error as? APIError, reason == .server(401) || reason == .server(403) {
                logout()
                message = String(localized: "Your session needs verification. Sign in again.")
            } else {
                message = String(localized: "We couldn’t check your plan. Check your connection and try again.")
            }
        }
    }

    private func startFresh(_ result: AccountService.Grant) {
        draft?.cancel()
        contacts.removeAll()
        draft = DraftStore(grant: result, service: service)
    }

    func logout() {
        vault.erase()
        staysSignedIn = false
        owed.forget()
        notices.forget()
        AiConsent.shared.forget()
        let token = (activeGrant ?? awaitingPlan ?? pending)?.access_token
        generation = UUID()
        appleLogin = AppleSignInAttempt()
        appleCredential = nil
        deletionOnly = false
        premium = false
        checkedAt = nil
        setupOffered = false
        shareNotice = ""
        contacts.removeAll()
        draft?.cancel()
        draft = nil
        // Also while the app is still locked, when no draft is open yet.
        DraftDisk.standard.eraseAll()
        PlanStudio.forget()
        activeGrant = nil
        pending = nil
        awaitingPlan = nil
        codeEmail = nil
        message = ""
        busy = false
        expiry?.cancel()
        if let token {
            Task { [service] in _ = try? await service.request("/auth/v1/logout?scope=local", token:token, body:[:]) }
        }
    }
}

/// The three calls that decide whether a saved sign-in opens. Tests replace them.
struct SessionChecks: Sendable {
    typealias Grant = AccountService.Grant
    var renew: @Sendable (AccountService, String) async throws -> Grant
    var validate: @Sendable (AccountService, Grant) async throws -> Grant
    var subscribed: @Sendable (AccountService, Grant) async throws -> Bool

    static let live = SessionChecks(renew:{ try await $0.renew($1) }, validate:{ try await $0.validate($1) },
                                    subscribed:{ try await $0.subscribed($1) })
}

// Staying signed in.
extension NativeAccount {
    /// A reply still belongs on screen when the same person is signed in, even if the sign-in renewed meanwhile.
    func isOpen(for asked: AccountService.Grant) -> Bool { grant?.user.id == asked.user.id }

    /// Only a sign-in that passed every check gets here. A deletion session never does.
    private func keep(_ result: AccountService.Grant) {
        guard let token = result.refresh_token, !token.isEmpty else { return }
        staysSignedIn = vault.save(SavedSession(refreshToken:token, person:result.user.id,
                                                appleIdentifier:appleCredential?.identifier))
    }

    /// Face ID, then a new sign-in from the saved one. `context` is a check App Lock has just passed.
    func resume(_ context: LAContext? = nil) async {
        guard awaitsUnlock, !busy else { return }
        let attempt = generation
        busy = true
        message = ""
        defer { if generation == attempt { busy = false } }
        do {
            guard let saved = try await vault.open(context) else {
                if generation == attempt { logout(); message = String(localized: "Sign in again to continue.") }
                return
            }
            await connect()
            guard generation == attempt else { return }
            var result = try await checks.renew(service, saved.refreshToken)
            guard generation == attempt else { return }
            guard result.user.id == saved.person else { throw APIError.server(401) }
            if saved.appleIdentifier != nil { appleCredential = saved.appleIdentifier.map(AppleCredential.init) }
            keep(result)
            result = try await checks.validate(service, result)
            guard generation == attempt else { return }
            if result.user.enrolled != nil && result.assurance != "aal2" {
                pending = result
                watchExpiry(result, attempt:attempt)
                return
            }
            result = bound(result, to:attempt)
            watchExpiry(result, attempt:attempt)
            setupOffered = true
            await openWorkspace(result, attempt:attempt)
        } catch let error as LAError {
            if generation == attempt { message = error.code == .userCancel ? "" : String(localized: "Vayad couldn’t confirm it’s you. Try again.") }
        } catch {
            guard generation == attempt else { return }
            if let refused = error as? APIError, [400, 401, 403].contains(where:{ refused == .server($0) }) {
                logout()
                message = String(localized: "Your session has ended. Sign in again.")
            } else {
                message = String(localized: "Couldn’t open your account. Check your connection and try again.")
            }
        }
    }

    /// Ties a sign-in to this one login: a refusal first asks for its replacement, and then locks.
    private func bound(_ grant: AccountService.Grant, to attempt: UUID) -> AccountService.Grant {
        var grant = grant
        grant.renewal = { [weak self] in await self?.replacement(for:$0, attempt:attempt) }
        grant.onUnauthorized = { [weak self] in
            guard let self, self.generation == attempt else { return }
            self.close(String(localized: "Your session needs verification. Sign in again."))
        }
        return grant
    }

    /// The open sign-in when it is newer than the refused one. Otherwise one renewal, if this sign-in may renew.
    private func replacement(for refused: AccountService.Grant, attempt: UUID) async -> AccountService.Grant? {
        guard generation == attempt, let open = grant else { return nil }
        if open.access_token == refused.access_token { _ = await renewOnce(open, attempt:attempt) }
        guard generation == attempt, let newer = grant, newer.access_token != refused.access_token else { return nil }
        return newer
    }

    private func renewOnce(_ old: AccountService.Grant, attempt: UUID) async -> Bool {
        if let renewing, renewing.attempt == attempt { return await renewing.work.value }
        let work = Task { await renewWhileOpen(old, attempt:attempt) }
        renewing = (attempt, work)
        let finished = await work.value
        if renewing?.attempt == attempt { renewing = nil }
        return finished
    }

    /// True when there is nothing left to renew here. A dropped connection is tried again until time runs out.
    private func renewWhileOpen(_ old: AccountService.Grant, attempt: UUID) async -> Bool {
        guard generation == attempt else { return true }
        guard foreground, staysSignedIn, let token = old.refresh_token, activeGrant != nil else { return false }
        do {
            let result = try await checks.renew(service, token)
            guard generation == attempt else { return true }
            guard result.user.id == old.user.id else { throw APIError.server(401) }
            use(result, attempt:attempt)
            return true
        } catch {
            guard generation == attempt else { return true }
            guard let refused = error as? APIError, [400, 401, 403].contains(where:{ refused == .server($0) }) else { return false }
            logout()
            message = String(localized: "Your session has ended. Sign in again.")
            return true
        }
    }

    /// The next sign-in of the same person, without leaving the page.
    private func use(_ next: AccountService.Grant, attempt: UUID) {
        let result = bound(next, to:attempt)
        keep(result)
        draft?.renew(result)
        activeGrant = result
        watchExpiry(result, attempt:attempt)
    }

    /// The first code of a new authenticator brings a stronger sign-in. The old one can't open private records any more.
    func confirm(_ factor: AccountService.Factor, code: String) async throws {
        guard let old = grant else { throw APIError.server(401) }
        let attempt = generation
        let result = try await service.verify(code, factor:factor, grant:old)
        if generation == attempt { return use(result, attempt:attempt) }
        // Vayad locked in the meantime. Its next opening needs the token that replaced the saved one.
        if awaitsUnlock, draft?.owner == old.user.id { keep(result) }
    }

    func refreshOwed() async {
        guard let grant else { return }
        await owed.load(grant, premium:premium)
    }

    func refreshNotices() async {
        guard let grant else { return }
        await notices.load(grant, premium:premium)
    }

    /// Ends the open session. With a saved sign-in the draft waits behind Face ID. Without one everything is cleared.
    private func close(_ reason: String) {
        guard staysSignedIn, !deletionOnly else {
            logout()
            message = reason
            return
        }
        generation = UUID()
        owed.close()
        notices.close()
        draft?.suspend()
        activeGrant = nil
        pending = nil
        awaitingPlan = nil
        codeEmail = nil
        appleCredential = nil
        premium = false
        checkedAt = nil
        busy = false
        message = ""
        expiry?.cancel()
    }
}

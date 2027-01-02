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
    private(set) var switchingAccount = false
    var contacts = [LocalContact]()
    var setupOffered = false
    var shareNotice = ""
    private let slots: AccountSlots
    private let vault: any SessionVault
    let owed: OwedStore
    let notices: NoticeStore
    let weather: LocalWeather
    #if os(iOS)
    let appleStore = AppleStoreSession()
    #endif
    private let checks: SessionChecks
    /// True while the device holds this sign-in behind Face ID or the passcode.
    private(set) var staysSignedIn: Bool
    /// Set by the scene. A sign-in renews by itself only while the person has Vayad open.
    var foreground = true {
        didSet {
            if !foreground { checkedAt = nil }
            weather.setForeground(foreground)
        }
    }

    init(service: AccountService = AccountService(), vault: (any SessionVault)? = nil, slots: AccountSlots? = nil,
         checks: SessionChecks = .live, owed: OwedStore? = nil, notices: NoticeStore? = nil, weather: LocalWeather? = nil) {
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
        self.weather = weather ?? LocalWeather(location: { AppleWeatherLocation() })
        staysSignedIn = kept.holdsSession
    }

    /// A saved sign-in is waiting for Face ID, and no other sign-in has begun.
    var awaitsUnlock: Bool {
        staysSignedIn && grant == nil && pending == nil && awaitingPlan == nil && codeEmail == nil && !deletionOnly
    }
    private var checkedAt: Date?
    private var checking: UUID?

    func recheckPlan() async { _ = await checkPlan(force: false) }

    /// Only the same open account can continue to a personalized email after a fresh check.
    func personalizedSupport() async -> URL? {
        guard foreground, premium, let login = grant?.login, await checkPlan(force: true) == true,
              !Task.isCancelled, foreground, grant?.login == login else { return nil }
        return SupportMail.link(subject: String(localized: "Vayad personalized support"))
    }

    /// Returning nil distinguishes an unavailable check from a verified Free account.
    func refreshStorePlan(for login: UUID) async -> Bool? {
        guard grant?.login == login else { return nil }
        return await checkPlan(force: true)
    }

    private func checkPlan(force: Bool) async -> Bool? {
        expireIfNeeded()
        let attempt = generation
        guard let current = grant, force || (checking == nil && Date().timeIntervalSince(checkedAt ?? .distantPast) > 60)
        else { return nil }
        // A pre-purchase read must never overwrite the delivery check that started after it.
        let request = UUID()
        checking = request
        defer { if checking == request { checking = nil } }
        let paid: Bool
        do {
            paid = try await checks.subscribed(service, current)
        } catch {
            guard !Task.isCancelled, checking == request, generation == attempt else { return nil }
            if error as? APIError == .server(423) {
                suspendForDeletion(current)
            } else if let reason = error as? APIError, reason == .server(401) || reason == .server(403) {
                close(refused:current)
            }
            // A temporary failure must not end an open session or claim a Free slot.
            return nil
        }
        guard !Task.isCancelled, checking == request, generation == attempt, grant != nil else { return nil }
        checkedAt = Date()
        guard slots.reserve(current.user.id, paid: paid, restoring: true) else {
            endSignIn()
            message = String(localized: "Free allows one account on this device. Log out of the previous account to switch.")
            return nil
        }
        premium = paid
        return paid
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

    func removeFromDevice() { logout() }

    /// Free replaces its one account. Premium may keep up to three anonymous associations.
    /// Either choice still requires a fresh sign-in and clears the previous local workspace.
    func useAnotherAccount() {
        guard grant != nil else { return }
        leaveDevice(keepSpot: premium)
        switchingAccount = true
    }


    /// A second sign-in never owns the active workspace or its Keychain item. It can
    /// only propose a switch to the exact login that opened the sheet.
    private var replacing: (owner: UUID, login: UUID)?
    private var approvedAddition = false
    var isAdding: Bool { replacing != nil }
    var proposal: AccountService.Grant? {
        guard approvedAddition, awaitingPlan?.isCurrent == true else { return nil }
        return awaitingPlan
    }

    func addingAccount() -> NativeAccount? {
        guard let current = grant, let login = current.login, !isAdding else { return nil }
        let candidate = NativeAccount(service: service, vault: NoVault(), slots: slots, checks: checks)
        candidate.replacing = (current.user.id, login)
        return candidate
    }

    /// Main-actor, no suspension between the final checks, changing the spot and
    /// opening the new draft. The previous login alone gets a remote sign-out.
    func acceptAccount(_ other: NativeAccount) -> Bool {
        guard let current = grant, let from = other.replacing, from.login == current.login,
              from.owner == current.user.id, !other.busy, let next = other.proposal,
              next.user.id != current.user.id, slots.isActive(current.user.id),
              deviceWork(for: current.user.id) != .locked,
              slots.canAdd(next.user.id, paid: other.premium) else { return false }
        let paid = other.premium
        let credential = other.appleCredential
        guard slots.reserve(next.user.id, paid: paid, cleanStart: true) else { return false }
        if !premium && paid { slots.remove(current.user.id) }
        other.lock()
        clearWorkspace()
        let verified = bound(next, to: generation)
        premium = paid
        checkedAt = Date()
        appleCredential = credential
        startFresh(verified)
        activeGrant = verified
        keep(verified)
        watchExpiry(verified, attempt: generation)
        return true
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
    var needsPlan: Bool { !deletionOnly && awaitingPlan != nil }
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
        endSignIn()
        message = String(localized: "Apple access ended. Sign in again to continue.")
    }
    private var googleLogin = GoogleSignInAttempt()

    func beginGoogleSignIn() -> GoogleSignInAttempt.Request {
        message = ""
        return googleLogin.begin()
    }

    func cancelGoogleSignIn(_ state: String) {
        googleLogin.cancel(state:state)
    }

    /// `returned` is the address that Google's page came back to. Only its one-time code leaves here, with the verifier
    /// of this attempt, and the account service decides who that is. From there on it is a sign-in like every other.
    func completeGoogleSignIn(state: String, returned: URL?) async {
        let body = googleLogin.consume(state:state, returned:returned)
        guard !busy, !deletionOnly, activeGrant == nil, awaitingPlan == nil,
              pending == nil, codeEmail == nil else { return }
        guard let body else {
            message = String(localized: "Google sign-in expired or didn’t finish. Try again.")
            return
        }
        await authenticate("/auth/v1/token?grant_type=pkce", body:body)
    }
    private(set) var deletionOnly = false
    private(set) var suspended = false
    private var suspendedLogin: UUID?
    private(set) var deletionNotice: String?
    var deletionGrant: AccountService.Grant? { deletionOnly && awaitingPlan?.isCurrent == true ? awaitingPlan : nil }

    /// A token may renew while a page is open. An earlier login, even of this person, cannot act for the new one.
    func deletionSession(for original: AccountService.Grant) -> AccountService.Grant? {
        guard original.login == generation, let current = deletionGrant ?? grant,
              current.user.id == original.user.id else { return nil }
        return current
    }

    /// A workspace refusal closes every scene and outstanding export. The verified person may check deletion
    /// and choose whether to reactivate. Do not reserve a slot, save the sign-in or reopen through a plan retry.
    func suspendForDeletion(_ refused: AccountService.Grant) {
        guard refused.login == generation else { return }
        if isAdding {
            endSignIn()
            message = String(localized: "This account is scheduled for deletion. Sign in separately to reactivate it.")
            return
        }
        if deletionOnly {
            suspended = true
            return
        }
        var current = activeGrant ?? awaitingPlan ?? refused
        let credential = appleCredential
        forgetSavedSignIn()
        lock()
        setupOffered = false
        shareNotice = ""
        guard current.isCurrent else { return }
        appleCredential = credential
        deletionOnly = true
        suspended = true
        suspendedLogin = refused.login
        current.refresh_token = nil
        let restricted = bound(current, to: generation)
        awaitingPlan = restricted
        watchExpiry(restricted, attempt: generation)
    }

    /// Unlike a full device logout, verification can be for a different person than the one who left work here.
    @discardableResult
    func deletionScheduled(_ deadline: Date, for grant: AccountService.Grant,
                           request: UUID? = nil, apple: AppleDeletionApproval? = nil) -> Task<Void, Never>? {
        // A concurrent workspace call can receive 423 before the scheduling reply arrives.
        // Only that same login can finish cleanup after its transition to the restricted page.
        let owner = grant.user.id
        let justSuspended = suspendedLogin != nil && suspendedLogin == grant.login && deletionGrant?.user.id == owner
        guard let current = justSuspended ? deletionGrant : deletionSession(for: grant) else { return nil }
        if draft?.owner == owner {
            draft?.chats.end()
            draft?.cancel()
            draft = nil
            contacts.removeAll()
        }
        PlanStudio.forget(for: owner)
        for use in AiConsent.Use.allCases { AiConsent.shared.change(to: false, for: owner, use) }
        SetupRecord().forget(owner)
        slots.remove(owner)
        var leftFiles = false
        for erase in [DraftDisk.standard.erase, DraftDisk.standard.erasePlan, ChatDisk.standard.erase] {
            do { try erase(owner) } catch { leftFiles = true }
        }
        // Close the workspace and erase the saved sign-in immediately. Only
        // the one confirmed request may use this session before remote logout.
        let code = apple?.code(for: grant)
        let finish = endSignIn { [weak self, service] attempt in
            guard let request, let code else { return }
            do {
                try await service.confirmAppleDeletion(request: request, code: code, grant: current)
                guard let self, generation == attempt, deletionNotice != nil else { return }
                deletionNotice = Self.scheduledNotice(deadline, usesApple: true, confirmed: true)
            } catch { /* Keep the retry instructions. The deletion still stands. */ }
        }
        deletionNotice = Self.scheduledNotice(deadline, usesApple: current.user.usesApple, confirmed: false)
        if leftFiles {
            message = String(localized: "Some files couldn’t be removed from this device. Contact support for help.")
        }
        return finish
    }

    private static func scheduledNotice(_ deadline: Date, usesApple: Bool, confirmed: Bool) -> String {
        let when = AccountDeletion.shown(deadline)
        let text = String(localized: "Deletion scheduled. To keep your account, sign in and choose Reactivate account before \(when).")
        guard usesApple else { return text }
        return text + " " + (confirmed
            ? String(localized: "Apple confirmed. We’ll disconnect Vayad when your account is deleted.")
            : String(localized: "To disconnect Apple, sign in again before that date and confirm with Apple. Your deletion stays scheduled."))
    }

    func reactivated(_ grant: AccountService.Grant) {
        guard deletionOnly, deletionSession(for: grant) != nil else { return }
        endSignIn()
        deletionNotice = String(localized: "Your account is active again. Sign in to continue.")
    }

    func signInAgainForDeletion() {
        guard deletionGrant != nil else { return }
        endSignIn()
        deletionNotice = String(localized: "Sign in again to check your account and choose whether to reactivate it.")
    }

    // A suspended scene may resume before its timer. The gate also checks the
    // deadline directly, so it never reopens an expired account in that interval.
    func expireIfNeeded() {
        if let current = activeGrant ?? awaitingPlan ?? pending, !current.isCurrent {
            close()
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
            self?.close()
        }
    }

    /// A verified deletion session gets no plan, account slot, draft or contact data.
    func startDeletion() {
        guard grant == nil, !busy else { return }
        endSignIn()
        deletionOnly = true
    }

    func authenticate(_ path: String, body: [String:String]) async {
        guard !busy, grant == nil, awaitingPlan == nil, pending == nil || body["code"] != nil else { return }
        deletionNotice = nil
        appleLogin = AppleSignInAttempt()
        googleLogin = GoogleSignInAttempt()
        if pending == nil && body["provider"] != "apple" { appleCredential = nil }
        let attempt = generation
        busy = true
        message = ""
        defer { if generation == attempt { busy = false } }
        do {
            let issued: AccountService.Grant
            if let pending, let factor = pending.user.enrolled, let code = body["code"] {
                issued = try await service.verify(code, factor:factor, grant:pending)
            } else {
                if path == "/auth/v1/otp", let email = body["email"] {
                    try await service.emailCode(email, existingOnly: deletionOnly)
                    if generation == attempt { codeEmail = email }
                    return
                }
                guard !deletionOnly || (path == "/auth/v1/verify" && codeEmail != nil) else { return }
                let requestedAt = Date()
                let data = try await service.request(path, body:body)
                issued = try AccountService.Grant.issued(data, requestedAt:requestedAt)
            }
            let result: AccountService.Grant
            do {
                guard generation == attempt else { throw CancellationError() }
                result = try await service.validate(issued)
                guard generation == attempt else { throw CancellationError() }
            } catch {
                // Back may run before the second login has reached pending or awaitingPlan.
                // Only the new session belongs to this sheet. Never revoke the open account.
                if isAdding && (generation != attempt || pending == nil) {
                    await Task { [service] in
                        _ = try? await service.request("/auth/v1/logout?scope=local", token: issued.access_token, body: [:])
                    }.value
                }
                throw error
            }
            if pending == nil, let factor = result.user.enrolled {
                pending = result
                watchExpiry(result, attempt:attempt)
                if factor.factor_type != "totp" { message = String(localized: "Complete this sign-in on the web.") }
                return
            }
            pending = nil
            codeEmail = nil
            let checked = bound(result, to:attempt)
            awaitingPlan = checked
            watchExpiry(checked, attempt:attempt)
            if !deletionOnly { await openWorkspace(checked, attempt:attempt) }
        } catch {
            if generation == attempt {
                if pending == nil { appleCredential = nil }
                // Never echo a provider response or identify which part of a sign-in was wrong.
                switch (path, (error as? APIError)?.status) {
                case (_, 429):
                    message = String(localized: "Too many attempts. Wait a few minutes before trying again.")
                case ("/auth/v1/verify", 403):
                    message = String(localized: "That code didn’t work. Check the digits, or send a new one.")
                default:
                    message = String(localized: "Couldn’t sign in. Check your connection or try another sign-in method.")
                }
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
            if let replacing {
                guard result.user.id != replacing.owner else {
                    endSignIn()
                    message = String(localized: "You’re already signed in to this account.")
                    return
                }
                guard slots.canAdd(result.user.id, paid: paid) else {
                    endSignIn()
                    message = String(localized: "Premium allows three accounts on this device. Log out of one to free a spot.")
                    return
                }
                premium = paid
                approvedAddition = true
                return
            }
            let work = deviceWork(for: result.user.id)
            guard work != .locked else {
                endSignIn()
                message = paid ? String(localized: "Work from another account is locked on this device. Sign in to that account and log out before switching.")
                    : String(localized: "Free allows one account on this device. Sign in to the previous account and log out to keep its work safe.")
                return
            }
            let restoring = staysSignedIn || work == .owned
            guard slots.reserve(result.user.id, paid: paid, cleanStart: !restoring, restoring: restoring) else {
                endSignIn()
                message = paid ? String(localized: "Premium allows three accounts on this device. Sign in to one of them and log out to free a spot.")
                    : String(localized: "Free allows one account on this device. Sign in to the previous account and log out to keep its work safe.")
                return
            }
            switchingAccount = false
            premium = paid
            checkedAt = Date()
            awaitingPlan = nil
            // After a lock the same person finds their draft again. Nobody else ever does.
            if let draft, draft.owner == result.user.id { draft.renew(result) } else { startFresh(result) }
            activeGrant = result
            keep(result)
        } catch {
            guard generation == attempt else { return }
            if error as? APIError == .server(423) {
                suspendForDeletion(result)
            } else if let reason = error as? APIError, reason == .server(401) || reason == .server(403) {
                close(refused:result)
            } else {
                message = String(localized: "We couldn’t check your plan. Check your connection and try again.")
            }
        }
    }

    /// Nothing may open over someone else's work, even when a Premium spot is available.
    /// Older versions have no active marker, so check the actual owner of each local file.
    private func deviceWork(for owner: UUID) -> DeviceFiles {
        if let draft { return draft.owner == owner ? .owned : .locked }
        guard contacts.isEmpty else { return .locked }
        let records = [DraftDisk.standard.files(for: owner), ChatDisk.standard.files(for: owner)]
        if records.contains(.locked) { return .locked }
        return records.contains(.owned) ? .owned : .empty
    }

    private func startFresh(_ result: AccountService.Grant) {
        draft?.cancel()
        contacts.removeAll()
        AiConsent.shared.keep(only:result.user.id)
        draft = DraftStore(grant: result, service: service)
    }

    /// Logs out, and takes what the account keeps on this device along. Every place that offers this says so first.
    func logout() { leaveDevice(keepSpot: false) }

    private func leaveDevice(keepSpot: Bool) {
        guard !isAdding else { endSignIn(); return }
        slots.leave(activeGrant?.user.id ?? draft?.owner, keepSpot: keepSpot)
        clearWorkspace()
    }

    private func clearWorkspace() {
        AiConsent.shared.forget()
        contacts.removeAll()
        draft?.cancel()
        draft = nil
        // Also while the app is still locked, when nothing is open yet.
        DraftDisk.standard.eraseAll()
        ChatDisk.standard.eraseAll()
        PlanStudio.forget()
        endSignIn()
    }

    /// Ends the sign-in. What the account keeps on this device stays, locked, for when the same person signs in again.
    func endSignIn() { _ = endSignIn(beforeRevoke: nil) }

    private func endSignIn(beforeRevoke: (@MainActor @Sendable (UUID) async -> Void)?) -> Task<Void, Never>? {
        switchingAccount = false
        let token = (activeGrant ?? awaitingPlan ?? pending)?.access_token
        forgetSavedSignIn()
        lock()
        deletionOnly = false
        suspended = false
        suspendedLogin = nil
        deletionNotice = nil
        setupOffered = false
        shareNotice = ""
        guard let token else { return nil }
        let attempt = generation
        return Task { [service] in
            await beforeRevoke?(attempt)
            _ = try? await service.request("/auth/v1/logout?scope=local", token:token, body:[:])
        }
    }

    private func forgetSavedSignIn() {
        vault.erase()
        staysSignedIn = false
    }

    /// Nothing of the account shows or leaves this device any more. The draft waits for the same person.
    private func lock() {
        weather.stop()
        #if os(iOS)
        appleStore.reset()
        #endif
        generation = UUID()
        appleLogin = AppleSignInAttempt()
        googleLogin = GoogleSignInAttempt()
        appleCredential = nil
        // Behind Face ID the widgets and the bell go on. Without a saved sign-in nobody may be coming back.
        approvedAddition = false
        // A pending addition never owns reminders or widgets.
        if !isAdding {
            if staysSignedIn {
                owed.close()
                notices.close()
            } else {
                owed.forget()
                notices.forget()
            }
        }
        draft?.suspend()
        activeGrant = nil
        pending = nil
        awaitingPlan = nil
        codeEmail = nil
        premium = false
        checkedAt = nil
        checking = nil
        busy = false
        message = ""
        expiry?.cancel()
    }
}

/// The calls that decide whether a sign-in opens and what stays when it ends. Tests replace them.
struct SessionChecks: Sendable {
    typealias Grant = AccountService.Grant
    var renew: @Sendable (AccountService, String) async throws -> Grant
    var validate: @Sendable (AccountService, Grant) async throws -> Grant
    var subscribed: @Sendable (AccountService, Grant) async throws -> Bool
    var wasEnded: @Sendable (AccountService, Grant) async -> Bool = { await $0.wasEnded($1) }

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
                if generation == attempt { closeForGood() }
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
                closeForGood()
            } else {
                message = String(localized: "Couldn’t open your account. Check your connection and try again.")
            }
        }
    }

    /// Ties a sign-in to this one login: a refusal first asks for its replacement, and then locks.
    private func bound(_ grant: AccountService.Grant, to attempt: UUID) -> AccountService.Grant {
        var grant = grant
        grant.login = attempt
        grant.onSuspended = { [weak self] in self?.suspendForDeletion($0) }
        grant.renewal = { [weak self] in await self?.replacement(for:$0, attempt:attempt) }
        grant.onUnauthorized = { [weak self] in
            guard let self, self.generation == attempt else { return }
            self.close(refused:self.activeGrant)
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
            if error as? APIError == .server(423) {
                suspendForDeletion(old)
                return true
            }
            guard let refused = error as? APIError, [400, 401, 403].contains(where:{ refused == .server($0) }) else { return false }
            closeForGood(refused:old)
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

    /// Ends the open session, which the person didn't ask for. The draft waits on this device: behind Face ID with a saved
    /// sign-in, and otherwise until the same person signs in again. `refused` is a sign-in that the service turned down.
    private func close(refused: AccountService.Grant? = nil) {
        guard !deletionOnly else {
            endSignIn()
            message = endedWords
            return
        }
        lock()
        if !staysSignedIn {
            message = refused == nil ? endedWords
                : String(localized: "Your sign-in has to be renewed. Sign in again to go on. What you were working on waits on this device.")
        }
        if let refused { forgetIfEnded(refused) }
    }

    /// The saved sign-in opens nothing any more.
    private func closeForGood(refused: AccountService.Grant? = nil) {
        forgetSavedSignIn()
        close()
        if let refused { forgetIfEnded(refused) }
    }

    /// Someone can end a sign-in on purpose, from another device, or delete the account. Then nothing waits here.
    private func forgetIfEnded(_ grant: AccountService.Grant) {
        // A different person's refused sign-in never acquired the workspace, even if the
        // provider subsequently confirms that their session was revoked.
        let owner = grant.user.id
        guard !isAdding, draft?.owner == owner || slots.isActive(owner) else { return }
        let attempt = generation
        Task {
            guard await checks.wasEnded(service, grant), generation == attempt,
                  activeGrant == nil, awaitingPlan == nil, pending == nil, !busy,
                  codeEmail == nil, !deletionOnly, deviceWork(for: owner) != .locked else { return }
            logout()
            message = endedWords
        }
    }

    /// For someone who didn't log out themselves, in the words of the web app.
    private var endedWords: String {
        let hasInvoice = draft.map { !$0.isBlank } ?? DraftDisk.standard.holdsInvoice
        return hasInvoice ? String(localized: "Your sign-in ended. Sign in again to go on with your invoice.")
            : String(localized: "Your sign-in ended. Sign in again to go on.")
    }
}

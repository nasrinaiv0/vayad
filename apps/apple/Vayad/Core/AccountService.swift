import Foundation
import LocalAuthentication
import Observation

/// Do not send bearer credentials, OTPs or invoice data through HTTP redirects.
final class RejectRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

/// A credential belongs to one authorization sheet. The provider echoes state
/// while Supabase verifies the raw nonce against Apple's identity token.
struct AppleSignInAttempt {
    struct Request {
        let state = UUID().uuidString
        let nonce = UUID().uuidString + UUID().uuidString
        let created: Date
    }
    private var current: Request?

    mutating func begin(now: Date = Date()) -> Request {
        let request = Request(created:now)
        current = request
        return request
    }

    mutating func cancel(state: String) {
        if state == current?.state { current = nil }
    }

    mutating func consume(returnedState: String?, identity: Data?, now: Date = Date()) -> [String:String]? {
        guard let request = current, request.state == returnedState else { return nil }
        current = nil
        guard (0..<600).contains(now.timeIntervalSince(request.created)),
              let identity, !identity.isEmpty, identity.count <= 16_384,
              let token = String(data:identity, encoding:.utf8),
              !token.contains(where: { $0.isWhitespace }) else { return nil }
        return ["provider":"apple", "id_token":token, "nonce":request.nonce]
    }
}

/// Access tokens stay in memory. Only SessionVault may keep a sign-in, behind the device's own check.
/// No privileged key, provider secret or persistent cookie store.
struct AccountService: Sendable {
    struct Factor: Decodable, Sendable {
        let id: UUID
        let factor_type: String
        let status: String
    }
    struct Person: Decodable, Sendable {
        let id: UUID
        let email: String?
        let factors: [Factor]?
        var usesApple = false
        var enrolled: Factor? { factors?.first { $0.status == "verified" } }
    }
    struct Grant: Sendable {
        let access_token: String
        let expiresAt: Date
        let user: Person
        /// Renews this sign-in once. The provider sends a replacement each time.
        var refresh_token: String?

        // Bound to one verified login. A forbidden operation or a temporary
        // outage does not invalidate other work in the same account.
        var onUnauthorized: (@MainActor @Sendable () -> Void)?
        func checkResponse(_ status: Int) async {
            if status == 401 { await onUnauthorized?() }
        }

        /// "aal2" after a second factor. It only decides which screen comes next: the service checks the token itself.
        var assurance: String? {
            struct Claims: Decodable { let aal: String? }
            let parts = access_token.split(separator:".", omittingEmptySubsequences:false)
            guard parts.count == 3 else { return nil }
            var text = parts[1].replacingOccurrences(of:"-", with:"+").replacingOccurrences(of:"_", with:"/")
            text += String(repeating:"=", count:(4 - text.count % 4) % 4)
            return Data(base64Encoded:text).flatMap { try? JSONDecoder().decode(Claims.self, from:$0) }?.aal
        }

        var isCurrent: Bool { !access_token.isEmpty && expiresAt > Date() }
        func requireCurrent() throws {
            guard isCurrent else { throw APIError.server(401) }
        }

        // Count the request and verification round trips against the provider's
        // lifetime. A shorter absolute expiry always wins, including after MFA.
        static func issued(_ data: Data, requestedAt: Date, matching previous: Person? = nil) throws -> Self {
            struct Response: Decodable {
                let access_token: String
                let expires_in: Int
                let expires_at: TimeInterval?
                let refresh_token: String?
                let user: Person?
            }
            let response = try JSONDecoder().decode(Response.self, from:data)
            guard let person = response.user ?? previous, previous == nil || previous?.id == person.id,
                  response.expires_in > 0, !response.access_token.isEmpty else { throw APIError.decoding }
            let relative = requestedAt.addingTimeInterval(TimeInterval(response.expires_in))
            let absolute = response.expires_at.map { Date(timeIntervalSince1970:$0) } ?? .distantFuture
            let grant = Self(access_token:response.access_token, expiresAt:min(relative,absolute), user:person,
                             refresh_token:response.refresh_token)
            try grant.requireCurrent()
            return grant
        }
    }

    /// The same authenticated capabilities response decides both web and native access.
    private struct Access: Decodable {
        let verified_identity: Bool
        let premium_designs: Bool
    }

    static func subscription(_ data: Data) throws -> Bool {
        let report = try JSONDecoder().decode(Access.self, from:data)
        guard report.verified_identity else { throw APIError.decoding }
        return report.premium_designs
    }

    func subscribed(_ grant: Grant) async throws -> Bool {
        let data = try await Self.workspace("/api/v1/capabilities", grant:grant)
        return try Self.subscription(data)
    }

    /// Reads the identity and the plan again. Throws unless both allow Premium work now.
    func confirmPremium(_ grant: Grant) async throws {
        _ = try await validate(grant)
        guard try await subscribed(grant) else { throw APIError.server(403) }
        try grant.requireCurrent()
    }

    func validate(_ grant: Grant) async throws -> Grant {
        let data = try await request("/auth/v1/user", grant:grant)
        let person = try JSONDecoder().decode(Person.self, from:data)
        guard person.id == grant.user.id else { throw APIError.decoding }
        return Grant(access_token:grant.access_token, expiresAt:grant.expiresAt, user:person, refresh_token:grant.refresh_token)
    }

    /// The old renewal token stops working, so the caller saves the new one before doing anything else.
    func renew(_ token: String) async throws -> Grant {
        let requestedAt = Date()
        let data = try await request("/auth/v1/token?grant_type=refresh_token", body:["refresh_token":token])
        return try Grant.issued(data, requestedAt:requestedAt)
    }

    private struct Challenge: Decodable { let id: UUID }
    private let origin = URL(string: "https://zeuvupohuhhmlwhcomnb.supabase.co")!
    private let key: String
    init(key: String = Bundle.main.object(forInfoDictionaryKey:"VayadAuthKey") as? String ?? "") {
        self.key = key
    }
    static func accepts(_ key: String) -> Bool {
        key.hasPrefix("sb_publishable_") && key.count > "sb_publishable_".count &&
            key.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
    }
    // A local catalog or a staging build must never silently sign in to the live service.
    private static let apiOrigin = "https://vayad.nasrinai.com"
    static func allowsSignIn(_ origin: String?) -> Bool { origin == apiOrigin }
    private static let session: URLSession? = {
        guard allowsSignIn(Bundle.main.object(forInfoDictionaryKey:"VayadAPIBaseURL") as? String) else { return nil }
        return URLSession(configuration:.ephemeral, delegate:RejectRedirect(), delegateQueue:nil)
    }()
    var configured: Bool { Self.accepts(key) && Self.session != nil }

    private struct PublicConfig: Decodable { let publishable: String }
    func resolved() async throws -> Self {
        if configured { return self }
        guard let session = Self.session else { throw APIError.offline }
        let url = URL(string:Self.apiOrigin + "/vayad-auth.json")!
        let (data,response) = try await session.data(for:URLRequest(url:url, timeoutInterval:10))
        guard response.url == url, (response as? HTTPURLResponse)?.statusCode == 200,
              data.count < 1024 else { throw APIError.decoding }
        let config = try JSONDecoder().decode(PublicConfig.self, from:data)
        guard Self.accepts(config.publishable) else { throw APIError.decoding }
        return Self(key:config.publishable)
    }

    private func makeRequest(_ path: String, token: String?) throws -> URLRequest {
        guard Self.accepts(key), let url = URL(string:path, relativeTo:origin)?.absoluteURL,
              url.host == origin.host, url.scheme == "https", url.port == nil else { throw APIError.offline }
        var request = URLRequest(url:url, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:15)
        request.setValue(key, forHTTPHeaderField:"apikey")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField:"Authorization") }
        return request
    }

    func request(_ path: String, grant: Grant, body: [String:String]? = nil) async throws -> Data {
        try grant.requireCurrent()
        let data = try await request(path, token:grant.access_token, body:body, owner:grant)
        try grant.requireCurrent()
        return data
    }

    fileprivate func request(_ path: String, token: String? = nil, body: [String:String]? = nil,
                             owner: Grant? = nil) async throws -> Data {
        var request = try makeRequest(path, token:token)
        if let body {
            request.httpMethod = "POST"
            request.httpBody = try JSONEncoder().encode(body)
            request.setValue("application/json", forHTTPHeaderField:"Content-Type")
        }
        return try await Self.perform(request, owner:owner)
    }

    func otpRequest(email: String, existingOnly: Bool) throws -> URLRequest {
        struct Request: Encodable {
            let email: String
            let create_user: Bool
        }
        var request = try makeRequest("/auth/v1/otp", token: nil)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try JSONEncoder().encode(Request(email: email, create_user: !existingOnly))
        return request
    }

    func emailCode(_ email: String, existingOnly: Bool) async throws {
        _ = try await Self.perform(otpRequest(email: email, existingOnly: existingOnly))
    }

    private static func perform(_ request: URLRequest, owner: Grant? = nil) async throws -> Data {
        guard let session else { throw APIError.offline }
        let (data,response) = try await session.data(for:request)
        await owner?.checkResponse((response as? HTTPURLResponse)?.statusCode ?? 0)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode)
        else { throw APIError.server((response as? HTTPURLResponse)?.statusCode ?? 0) }
        return data
    }

    /// Account data requires an exact first-party origin, including in debug builds.
    static func workspace(_ path:String, grant:Grant, body:Data? = nil, pdf:Bool = false) async throws -> Data {
        try grant.requireCurrent()
        guard let session, path.hasPrefix("/api/v1/"), let url = URL(string:apiOrigin + path),
              url.host == "vayad.nasrinai.com" else { throw APIError.offline }
        var request = URLRequest(url:url, cachePolicy:.reloadIgnoringLocalCacheData, timeoutInterval:15)
        request.setValue("Bearer " + grant.access_token, forHTTPHeaderField:"Authorization")
        request.setValue("personal", forHTTPHeaderField:"X-Vayad-Workspace")
        let type = pdf ? "application/pdf" : "application/json"
        request.setValue(type, forHTTPHeaderField:"Accept")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField:"Content-Type")
            request.httpBody = body
        }
        let (data, response) = try await session.data(for:request)
        try grant.requireCurrent()
        guard let http = response as? HTTPURLResponse else { throw APIError.decoding }
        await grant.checkResponse(http.statusCode)
        if http.statusCode == 422 && path == "/api/v1/draft/invoice-totals" {
            throw APIError.validation("Check quantities, prices and percentages.")
        }
        guard http.statusCode == 200 else { throw APIError.server(http.statusCode) }
        guard http.mimeType == type else { throw APIError.decoding }
        if pdf {
            guard data.starts(with:Data("%PDF-".utf8)), data.count <= 12 * 1024 * 1024,
                  String(decoding:data.suffix(64), as:UTF8.self)
                    .trimmingCharacters(in:.whitespacesAndNewlines).hasSuffix("%%EOF")
            else { throw APIError.decoding }
        }
        return data
    }

    func verify(_ code: String, factor: Factor, grant: Grant) async throws -> Grant {
        guard factor.factor_type == "totp" else { throw APIError.validation("Unsupported factor") }
        let path = "/auth/v1/factors/" + factor.id.uuidString.lowercased()
        let data = try await request(path + "/challenge", grant:grant, body:[:])
        let challenge = try JSONDecoder().decode(Challenge.self, from:data)
        let requestedAt = Date()
        let result = try await request(path + "/verify", grant:grant,
                                       body:["challenge_id":challenge.id.uuidString.lowercased(),"code":code])
        return try Grant.issued(result, requestedAt:requestedAt, matching:grant.user)
    }
}

enum DraftFolder: Hashable, Sendable {
    case active, archived

    func listPath(owner: UUID, offset: Int = 0) -> String {
        let filter = self == .active ? "is.null" : "not.is.null"
        return "/rest/v1/invoice_drafts?select=id,currency,created_at,items,archive:invoice_draft_archive(draft_id)" +
            "&owner_id=eq.\(owner.uuidString.lowercased())&archive=\(filter)&order=created_at.desc,id.desc&limit=51" +
            (offset > 0 ? "&offset=\(offset)" : "")
    }
}

extension AccountService {
    // Never target the financial document itself. The only deletion restores one list membership.
    func archiveRequest(id: UUID, destination: DraftFolder, grant: Grant) throws -> URLRequest {
        try grant.requireCurrent()
        let draft = id.uuidString.lowercased()
        let owner = grant.user.id.uuidString.lowercased()
        let path = "/rest/v1/invoice_draft_archive?select=draft_id"
        let filter = destination == .active ? "&owner_id=eq.\(owner)&draft_id=eq.\(draft)" : ""
        var request = try makeRequest(path + filter, token:grant.access_token)
        request.setValue("return=representation", forHTTPHeaderField:"Prefer")
        switch destination {
        case .archived:
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField:"Content-Type")
            request.httpBody = try JSONEncoder().encode(["draft_id":draft])
        case .active:
            request.httpMethod = "DELETE"
        }
        return request
    }

    static func confirmMove(id: UUID, data: Data) throws {
        struct Membership: Decodable { let draft_id: UUID }
        let rows = try JSONDecoder().decode([Membership].self, from:data)
        guard rows.count == 1, rows.first?.draft_id == id else { throw APIError.decoding }
    }

    func moveDraft(id: UUID, to destination: DraftFolder, grant: Grant) async throws {
        let request = try archiveRequest(id:id, destination:destination, grant:grant)
        let data = try await Self.perform(request, owner:grant)
        try grant.requireCurrent()
        try Self.confirmMove(id:id, data:data)
    }
}

// Apply the same rule to the provider response, grant, and second-factor reply.
// Missing flags are allowed for providers that omit false values.
extension AccountService.Person {
    private enum Field: String, CodingKey { case id, email, factors, is_anonymous, app_metadata }
    private struct Providers: Decodable { let providers: [String]? }

    init(from decoder: Decoder) throws {
        let record = try decoder.container(keyedBy:Field.self)
        guard try record.decodeIfPresent(Bool.self, forKey:.is_anonymous) != true else {
            throw APIError.decoding
        }
        id = try record.decode(UUID.self, forKey:.id)
        email = try record.decodeIfPresent(String.self, forKey:.email)
        factors = try record.decodeIfPresent([AccountService.Factor].self, forKey:.factors)
        let linked = try record.decodeIfPresent(Providers.self, forKey:.app_metadata)
        usesApple = linked?.providers?.contains("apple") == true
    }
}

struct LocalContact: Identifiable {
    let id = UUID()
    let name: String
}

@MainActor @Observable
final class NativeAccount {
    private(set) var service = AccountService()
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

    init(vault: (any SessionVault)? = nil, slots: AccountSlots? = nil, checks: SessionChecks = .live,
         owed: OwedStore? = nil, notices: NoticeStore? = nil) {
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
                close("Your session needs verification. Sign in again.")
            }
            // A temporary failure must not end an open session or claim a Free slot.
            return
        }
        guard !Task.isCancelled, generation == attempt, grant != nil else { return }
        checkedAt = Date()
        guard slots.reserve(current.user.id, paid:paid) else {
            logout()
            message = "This device already has a Free account. Sign in with the first account or remove it in Your account."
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
                shareNotice = "Your access changed. Nothing was shared."
                checkedAt = nil
                await recheckPlan()
            } else {
                shareNotice = "We couldn’t confirm your access. Nothing was shared. Try again."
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
            message = "Apple sign-in expired or didn’t finish. Try again."
            return
        }
        appleCredential = AppleCredential(identifier:identifier)
        await authenticate("/auth/v1/token?grant_type=id_token", body:body)
    }

    func appleAuthorizationRevoked(matching expected: AppleCredential? = nil) {
        guard let appleCredential, expected == nil || expected == appleCredential else { return }
        logout()
        message = "Apple access ended. Sign in again to continue."
    }
    private(set) var deletionOnly = false
    var deletionGrant: AccountService.Grant? { deletionOnly && awaitingPlan?.isCurrent == true ? awaitingPlan : nil }

    // A suspended scene may resume before its timer. The gate also checks the
    // deadline directly, so it never reopens an expired account in that interval.
    func expireIfNeeded() {
        if let current = activeGrant ?? awaitingPlan ?? pending, !current.isCurrent {
            close("Your session has expired. Sign in again.")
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
                    if await self?.renewWhileOpen(result, attempt:attempt) == true { return }
                    try await Task.sleep(for:.seconds(max(0.1, min(20, result.expiresAt.timeIntervalSinceNow))))
                }
            } catch { return }
            guard !Task.isCancelled, self?.generation == attempt else { return }
            self?.close("Your session has expired. Sign in again.")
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
                    if factor.factor_type != "totp" { message = "Complete this sign-in on the web." }
                    return
                }
            }
            guard generation == attempt else { return }
            pending = nil
            codeEmail = nil
            var checked = result
            checked.onUnauthorized = { [weak self] in
                guard let self, self.generation == attempt else { return }
                self.close("Your session needs verification. Sign in again.")
            }
            awaitingPlan = checked
            watchExpiry(checked, attempt:attempt)
            if !deletionOnly { await openWorkspace(checked, attempt:attempt) }
        } catch {
            if generation == attempt {
                if pending == nil { appleCredential = nil }
                message = "Couldn’t sign in. Check your connection or try another sign-in method."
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
                message = paid ? "Premium allows three accounts on this device. Remove an account first."
                    : "Free allows one account on this device. Sign in with the first account or remove it in Your account."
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
                message = "Your session needs verification. Sign in again."
            } else {
                message = "We couldn’t check your plan. Check your connection and try again."
            }
        }
    }

    private func startFresh(_ result: AccountService.Grant) {
        draft?.cancel()
        contacts.removeAll()
        draft = DraftStore(grant:result)
    }

    func logout() {
        vault.erase()
        staysSignedIn = false
        owed.forget()
        notices.forget()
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
                if generation == attempt { logout(); message = "Sign in again to continue." }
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
            result.onUnauthorized = { [weak self] in
                guard let self, self.generation == attempt else { return }
                self.close("Your session needs verification. Sign in again.")
            }
            watchExpiry(result, attempt:attempt)
            setupOffered = true
            await openWorkspace(result, attempt:attempt)
        } catch let error as LAError {
            if generation == attempt { message = error.code == .userCancel ? "" : "Vayad couldn’t confirm it’s you. Try again." }
        } catch {
            guard generation == attempt else { return }
            if let refused = error as? APIError, [400, 401, 403].contains(where:{ refused == .server($0) }) {
                logout()
                message = "Your session has ended. Sign in again."
            } else {
                message = "Couldn’t open your account. Check your connection and try again."
            }
        }
    }

    /// True when there is nothing left to renew here. A dropped connection is tried again until time runs out.
    private func renewWhileOpen(_ old: AccountService.Grant, attempt: UUID) async -> Bool {
        guard generation == attempt else { return true }
        guard foreground, staysSignedIn, let token = old.refresh_token, activeGrant != nil else { return false }
        do {
            var result = try await checks.renew(service, token)
            guard generation == attempt else { return true }
            guard result.user.id == old.user.id else { throw APIError.server(401) }
            result.onUnauthorized = old.onUnauthorized
            keep(result)
            draft?.renew(result)
            activeGrant = result
            watchExpiry(result, attempt:attempt)
            return true
        } catch {
            guard generation == attempt else { return true }
            guard let refused = error as? APIError, [400, 401, 403].contains(where:{ refused == .server($0) }) else { return false }
            logout()
            message = "Your session has ended. Sign in again."
            return true
        }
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

extension AccountService {
    /// Row-level security determines the requester. Clients send only a request kind
    /// or a conditional cancellation, never an identity or a final decision.
    func privacyRequest(_ action: PrivacyAction, grant: Grant) throws -> URLRequest {
        try grant.requireCurrent()
        let base = "/rest/v1/privacy_requests?select=id,requester_id,kind,status,created_at"
        let own = "&requester_id=eq.\(grant.user.id.uuidString)"
        var request: URLRequest
        switch action {
        case .history(let deletionOnly):
            let filter = deletionOnly ? "&kind=eq.account_deletion" : ""
            return try makeRequest(base + own + filter + "&order=created_at.desc,id.asc&limit=30",
                                   token: grant.access_token)
        case .submit(let kind):
            request = try makeRequest(base, token: grant.access_token)
            request.httpMethod = "POST"
            request.httpBody = try JSONEncoder().encode(["kind": kind.rawValue])
        case .cancel(let id):
            request = try makeRequest(base + own + "&id=eq.\(id.uuidString)&status=eq.received",
                                      token: grant.access_token)
            request.httpMethod = "PATCH"
            request.httpBody = try JSONEncoder().encode(["status": "cancelled"])
        }
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("return=representation", forHTTPHeaderField: "Prefer")
        return request
    }

    /// Apple's code works once and for five minutes. The server checks that it belongs to this account.
    static func appleDeletionBody(request: UUID, code: Data?) throws -> Data {
        guard let code, !code.isEmpty, code.count <= 2_048, let text = String(data: code, encoding: .utf8)
        else { throw APIError.decoding }
        return try JSONEncoder().encode(["request_id": request.uuidString.lowercased(), "code": text])
    }

    func confirmAppleDeletion(request: UUID, code: Data?, grant: Grant) async throws {
        struct Confirmation: Decodable { let status: String }
        let body = try Self.appleDeletionBody(request: request, code: code)
        let data = try await Self.workspace("/api/v1/account/deletion/apple", grant: grant, body: body)
        guard try JSONDecoder().decode(Confirmation.self, from: data).status == "confirmed" else {
            throw APIError.decoding
        }
    }

    func privacyAvailable(grant: Grant) async throws -> Bool {
        let data = try await request("/rest/v1/rpc/privacy_intake_available", grant:grant, body: [:])
        return try JSONDecoder().decode(Bool.self, from: data)
    }

    func privacyRecords(_ action: PrivacyAction, grant: Grant) async throws -> [PrivacyRecord] {
        try Task.checkCancellation()
        let response = try await Self.perform(privacyRequest(action, grant: grant), owner:grant)
        try grant.requireCurrent()
        return try PrivacyRecord.validate(response, for: action, owner: grant.user.id)
    }
}

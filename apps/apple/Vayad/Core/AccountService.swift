import Foundation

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
        /// Asks the account for the sign-in that replaces this one after a 401. Nil when there is none.
        var renewal: (@MainActor @Sendable (Grant) async -> Grant?)?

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
        try Self.subscription(await capabilityReport(grant).data)
    }

    /// What this account can use now, for screens that offer more than the plan alone decides.
    func capabilities(_ grant: Grant) async throws -> Capabilities {
        let report = try await capabilityReport(grant)
        _ = try Self.subscription(report.data)
        return try report.decoded()
    }

    private func capabilityReport(_ grant: Grant) async throws -> Reply {
        try await send(grant) { try Self.vayadRequest(.get, "/api/v1/capabilities", token:$0.access_token) }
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
    static let accounts = URL(string: "https://zeuvupohuhhmlwhcomnb.supabase.co")!
    let key: String
    private let ownSession: URLSession?
    /// Starts with the first request. Opening the app must not start it: the store pictures put their answers in just after that.
    var session: URLSession? { ownSession ?? Self.live }
    /// Tests give it a session of their own.
    init(key: String = Bundle.main.object(forInfoDictionaryKey:"VayadAuthKey") as? String ?? "",
         session: URLSession? = nil) {
        self.key = key
        ownSession = session
    }
    static func accepts(_ key: String) -> Bool {
        key.hasPrefix("sb_publishable_") && key.count > "sb_publishable_".count &&
            key.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "_" || $0 == "-") }
    }
    // A local catalog or a staging build must never silently sign in to the live service.
    static let apiOrigin = "https://vayad.nasrinai.com"
    static func allowsSignIn(_ origin: String?) -> Bool { origin == apiOrigin }
    private static let live: URLSession? = {
        guard allowsSignIn(Bundle.main.object(forInfoDictionaryKey:"VayadAPIBaseURL") as? String) else { return nil }
        return URLSession(configuration:.ephemeral, delegate:RejectRedirect(), delegateQueue:nil)
    }()
    var configured: Bool { Self.accepts(key) && session != nil }

    private struct PublicConfig: Decodable { let publishable: String }
    func resolved() async throws -> Self {
        if configured { return self }
        guard let session else { throw APIError.offline }
        let url = URL(string:Self.apiOrigin + "/vayad-auth.json")!
        let (data,response) = try await session.data(for:URLRequest(url:url, timeoutInterval:10))
        guard response.url == url, (response as? HTTPURLResponse)?.statusCode == 200,
              data.count < 1024 else { throw APIError.decoding }
        let config = try JSONDecoder().decode(PublicConfig.self, from:data)
        guard Self.accepts(config.publishable) else { throw APIError.decoding }
        return Self(key:config.publishable, session:ownSession)
    }

    func request(_ path: String, grant: Grant, body: [String:String]? = nil) async throws -> Data {
        let data = try body.map(Self.json)
        return try await send(grant) {
            try databaseRequest(data == nil ? .get : .post, path, token:$0.access_token, body:data)
        }.data
    }

    func request(_ path: String, token: String? = nil, body: [String:String]? = nil) async throws -> Data {
        let data = try body.map(Self.json)
        return try await send(databaseRequest(data == nil ? .get : .post, path, token:token, body:data)).data
    }

    func otpRequest(email: String, existingOnly: Bool) throws -> URLRequest {
        struct Request: Encodable {
            let email: String
            let create_user: Bool
        }
        return try databaseRequest(.post, "/auth/v1/otp", token:nil,
                                   body:Self.json(Request(email:email, create_user:!existingOnly)))
    }

    func emailCode(_ email: String, existingOnly: Bool) async throws {
        _ = try await send(otpRequest(email:email, existingOnly:existingOnly))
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
        let path = "/rest/v1/invoice_draft_archive?select=draft_id"
        switch destination {
        case .archived:
            return try databaseRequest(.post, path, token:grant.access_token, body:Self.json(["draft_id":draft]),
                                       prefer:"return=representation")
        case .active:
            let own = "&owner_id=eq.\(grant.user.id.uuidString.lowercased())&draft_id=eq.\(draft)"
            return try databaseRequest(.delete, path + own, token:grant.access_token, prefer:"return=representation")
        }
    }

    static func confirmMove(id: UUID, data: Data) throws {
        struct Membership: Decodable { let draft_id: UUID }
        let rows = try JSONDecoder().decode([Membership].self, from:data)
        guard rows.count == 1, rows.first?.draft_id == id else { throw APIError.decoding }
    }

    func moveDraft(id: UUID, to destination: DraftFolder, grant: Grant) async throws {
        let moved = try await send(grant) { try archiveRequest(id:id, destination:destination, grant:$0) }
        try Self.confirmMove(id:id, data:moved.data)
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

extension AccountService {
    /// Row-level security determines the requester. Clients send only a request kind
    /// or a conditional cancellation, never an identity or a final decision.
    func privacyRequest(_ action: PrivacyAction, grant: Grant) throws -> URLRequest {
        try grant.requireCurrent()
        let base = "/rest/v1/privacy_requests?select=id,requester_id,kind,status,created_at"
        let own = "&requester_id=eq.\(grant.user.id.uuidString)"
        let returned = "return=representation"
        switch action {
        case .history(let deletionOnly):
            let filter = deletionOnly ? "&kind=eq.account_deletion" : ""
            return try databaseRequest(.get, base + own + filter + "&order=created_at.desc,id.asc&limit=30",
                                       token: grant.access_token)
        case .submit(let kind):
            return try databaseRequest(.post, base, token: grant.access_token,
                                       body: Self.json(["kind": kind.rawValue]), prefer: returned)
        case .cancel(let id):
            return try databaseRequest(.patch, base + own + "&id=eq.\(id.uuidString)&status=eq.received",
                                       token: grant.access_token, body: Self.json(["status": "cancelled"]), prefer: returned)
        }
    }

    /// Apple's code works once and for five minutes. The server checks that it belongs to this account.
    static func appleDeletionBody(request: UUID, code: Data?) throws -> Data {
        guard let code, !code.isEmpty, code.count <= 2_048, let text = String(data: code, encoding: .utf8)
        else { throw APIError.decoding }
        return try json(["request_id": request.uuidString.lowercased(), "code": text])
    }

    func confirmAppleDeletion(request: UUID, code: Data?, grant: Grant) async throws {
        struct Confirmation: Decodable { let status: String }
        let body = try Self.appleDeletionBody(request: request, code: code)
        let reply = try await send(grant) {
            try Self.vayadRequest(.post, "/api/v1/account/deletion/apple", token: $0.access_token, body: body)
        }
        let answer: Confirmation = try reply.decoded()
        guard answer.status == "confirmed" else { throw APIError.decoding }
    }

    func privacyAvailable(grant: Grant) async throws -> Bool {
        try await database(.post, "/rest/v1/rpc/privacy_intake_available", grant: grant, body: [String: String]())
    }

    func privacyRecords(_ action: PrivacyAction, grant: Grant) async throws -> [PrivacyRecord] {
        try Task.checkCancellation()
        let reply = try await send(grant) { try privacyRequest(action, grant: $0) }
        return try PrivacyRecord.validate(reply.data, for: action, owner: grant.user.id)
    }
}

extension AccountService {
    static let reviewPath = "/api/v1/guest/entry"

    func reviewSession(_ body: [String:String]) async throws -> Data {
        guard configured else { throw APIError.offline }
        var request = URLRequest(url: URL(string: Self.apiOrigin + Self.reviewPath)!,
                                 cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = "POST"
        request.httpShouldHandleCookies = false
        request.httpBody = try Self.json(body)
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        return try await send(request).data
    }
}

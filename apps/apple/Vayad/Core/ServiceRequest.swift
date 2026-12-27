import Foundation

/// Do not send bearer credentials, OTPs or invoice data through HTTP redirects.
final class RejectRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask,
                    willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest,
                    completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(nil)
    }
}

enum HTTPMethod: String, Sendable {
    case get = "GET", post = "POST", put = "PUT", patch = "PATCH", delete = "DELETE"
    /// The service refuses these without exactly one JSON content type, also when they carry no body.
    fileprivate var writes: Bool { self == .post || self == .put || self == .patch }
}

/// How much one request may carry. These are the service's own limits, checked here first, so the person
/// hears at once what to do. services/api/tests/test_apple_requests.py compares them with the service.
enum RequestLimit {
    static let standard = 16_384
    static let totals = 131_072
    static let collection = 49_152
    static let draft = 465_536
    static let client = 161_536
    static let email = 473_728
    static let messages = 65_536

    static func bytes(_ method: HTTPMethod, _ path: String) -> Int {
        let route = path.prefix { $0 != "?" }
        if route == "/api/v1/draft/invoice-totals" { return totals }
        if ["/api/v1/draft/email", "/api/v1/draft/email/preview", "/api/v1/follow-ups"].contains(route) { return email }
        if route == "/api/v1/personal/messages" { return messages }
        if route.hasPrefix("/api/v1/personal/clients/") { return client }
        if route.hasPrefix("/api/v1/personal/drafts/") { return draft }
        if route.hasPrefix("/api/v1/templates/VAY-"), route.hasSuffix("/draft.pdf") { return draft }
        if method == .put, route.hasPrefix("/api/v1/automation/group-collection/workflows/") { return collection }
        if route == "/api/v1/automation/group-collection/preview" { return collection }
        return standard
    }
}

/// Requests that need a sign-in. They go to two exact addresses: the Vayad service and the account database.
/// Nothing here writes to a log, and an error never repeats the address, which can hold a client's name.
extension AccountService {
    struct Reply: Sendable {
        let status: Int
        let type: String?
        let data: Data

        func decoded<Answer: Decodable>() throws -> Answer {
            guard type == "application/json" else { throw APIError.decoding }
            do { return try JSONDecoder().decode(Answer.self, from: data) } catch { throw APIError.decoding }
        }
    }

    // MARK: The Vayad service

    /// Asks the Vayad service for something, or changes something and reads the answer.
    /// `path` starts with "/api/v1/". An AI answer needs a longer `wait`.
    func vayad<Answer: Decodable>(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)? = nil,
                                  wait: TimeInterval = 15) async throws -> Answer {
        try await reply(method, path, grant: grant, body: body, wait: wait).decoded()
    }

    /// Changes something when there is nothing to read in the answer.
    func vayad(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)? = nil,
               wait: TimeInterval = 15) async throws {
        _ = try await reply(method, path, grant: grant, body: body, wait: wait)
    }

    private func reply(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)?,
                       wait: TimeInterval) async throws -> Reply {
        let data = try body.map(Self.json)
        return try await send(grant) {
            try Self.vayadRequest(method, path, token: $0.access_token, body: data, wait: wait)
        }
    }

    static func json(_ value: any Encodable) throws -> Data {
        let encoder = JSONEncoder()
        // An escaped slash is one byte more, and a logo is full of them.
        encoder.outputFormatting = .withoutEscapingSlashes
        return try encoder.encode(value)
    }

    static func vayadRequest(_ method: HTTPMethod, _ path: String, token: String, body: Data? = nil,
                             accept: String = "application/json", wait: TimeInterval = 15) throws -> URLRequest {
        guard path.hasPrefix("/api/v1/"), let url = URL(string: apiOrigin + path), url.host == "vayad.nasrinai.com"
        else { throw APIError.offline }
        guard (body?.count ?? 0) <= RequestLimit.bytes(method, path) else { throw APIError.server(413) }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: wait)
        request.httpMethod = method.rawValue
        request.httpBody = body
        request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
        request.setValue("personal", forHTTPHeaderField: "X-Vayad-Workspace")
        request.setValue(accept, forHTTPHeaderField: "Accept")
        if method.writes { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        return request
    }

    /// The bytes of an answer, for a PDF and for screens that decode by themselves.
    static func workspace(_ path: String, grant: Grant, body: Data? = nil, pdf: Bool = false) async throws -> Data {
        let type = pdf ? "application/pdf" : "application/json"
        let reply: Reply
        do {
            reply = try await AccountService().send(grant) {
                try vayadRequest(body == nil ? .get : .post, path, token: $0.access_token, body: body, accept: type)
            }
        } catch APIError.server(422, let words) where path == "/api/v1/draft/invoice-totals" {
            throw APIError.validation(words ?? String(localized: "Check quantities, prices and percentages."))
        }
        guard reply.status == 200, reply.type == type else { throw APIError.decoding }
        if pdf {
            guard reply.data.starts(with: Data("%PDF-".utf8)), reply.data.count <= 12 * 1024 * 1024,
                  String(decoding: reply.data.suffix(64), as: UTF8.self)
                    .trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix("%%EOF")
            else { throw APIError.decoding }
        }
        return reply.data
    }

    // MARK: The account database

    /// Reads or changes the person's own rows. Row-level security decides which rows those are.
    /// `path` starts with "/rest/v1/". `prefer` is PostgREST's header, such as "return=representation".
    func database<Answer: Decodable>(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)? = nil,
                                     prefer: String? = nil) async throws -> Answer {
        try await rows(method, path, grant: grant, body: body, prefer: prefer).decoded()
    }

    func database(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)? = nil,
                  prefer: String? = nil) async throws {
        _ = try await rows(method, path, grant: grant, body: body, prefer: prefer)
    }

    private func rows(_ method: HTTPMethod, _ path: String, grant: Grant, body: (any Encodable)?,
                      prefer: String?) async throws -> Reply {
        guard path.hasPrefix("/rest/v1/") else { throw APIError.offline }
        let data = try body.map(Self.json)
        return try await send(grant) {
            try databaseRequest(method, path, token: $0.access_token, body: data, prefer: prefer)
        }
    }

    func databaseRequest(_ method: HTTPMethod, _ path: String, token: String?, body: Data? = nil,
                         prefer: String? = nil) throws -> URLRequest {
        guard Self.accepts(key), let url = URL(string: path, relativeTo: Self.accounts)?.absoluteURL,
              url.host == Self.accounts.host, url.scheme == "https", url.port == nil else { throw APIError.offline }
        var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 15)
        request.httpMethod = method.rawValue
        request.httpBody = body
        request.setValue(key, forHTTPHeaderField: "apikey")
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let prefer { request.setValue(prefer, forHTTPHeaderField: "Prefer") }
        if body != nil { request.setValue("application/json", forHTTPHeaderField: "Content-Type") }
        return request
    }

    // MARK: Sending

    /// Sends a request for the signed-in person. The service checks the sign-in before it does anything, so a
    /// request it answered with 401 can be repeated safely. That happens once, with a sign-in the account renewed.
    func send(_ grant: Grant, _ prepare: (Grant) throws -> URLRequest) async throws -> Reply {
        try grant.requireCurrent()
        var used = grant
        var reply = try await exchange(prepare(used))
        if reply.status == 401, let renewed = await used.renewal?(used) {
            used = renewed
            reply = try await exchange(prepare(used))
        }
        await used.checkResponse(reply.status)
        try used.requireCurrent()
        return try accepted(reply)
    }

    /// Sends a request that comes before a sign-in, or ends one.
    func send(_ request: URLRequest) async throws -> Reply { try await accepted(exchange(request)) }

    /// Someone ended this sign-in from another device, or the account is gone. The provider can tell that only while the
    /// sign-in itself would still be good.
    func wasEnded(_ grant: Grant) async -> Bool {
        guard grant.isCurrent, let request = try? databaseRequest(.get, "/auth/v1/user", token: grant.access_token),
              let reply = try? await exchange(request), reply.status == 403,
              let answer = try? JSONSerialization.jsonObject(with: reply.data) as? [String: Any] else { return false }
        let code = answer["error_code"] as? String ?? answer["code"] as? String
        return code == "session_not_found" || code == "user_not_found"
    }

    private func accepted(_ reply: Reply) throws -> Reply {
        guard (200..<300).contains(reply.status) else { throw APIError.refused(reply.status, reply.data) }
        return reply
    }

    private func exchange(_ request: URLRequest) async throws -> Reply {
        guard let session else { throw APIError.offline }
        do {
            let (data, response) = try await session.data(for: request)
            guard let answer = response as? HTTPURLResponse else { throw APIError.decoding }
            return Reply(status: answer.statusCode, type: answer.mimeType, data: data)
        } catch let error as URLError {
            switch error.code {
            case .cancelled: throw CancellationError()
            case .notConnectedToInternet, .networkConnectionLost, .dataNotAllowed: throw APIError.offline
            default: throw APIError.server(0)
            }
        }
    }
}

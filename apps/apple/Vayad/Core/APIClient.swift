import Foundation

enum APIError: LocalizedError {
    case validation(String)
    /// What the service answered, with its own words when it wrote some for people. 0 means it never answered.
    case server(Int, String? = nil)
    case offline
    case decoding

    /// The answer's status, or nil when the problem was on this side.
    var status: Int? { if case .server(let status, _) = self { status } else { nil } }

    var errorDescription: String? {
        switch self {
        case .validation(let message): message
        case .server(let status, let words): words ?? Self.words(for: status)
        case .offline: "You're offline. Check your connection and try again."
        case .decoding: "Unexpected response from the service."
        }
    }

    private static func words(for status: Int) -> String {
        switch status {
        case 0: "Vayad didn’t answer. Check your connection and try again."
        case 401: "Your session needs verification. Sign in again."
        case 403: "Your plan or sign-in doesn’t allow this."
        case 404: "This isn’t available any more."
        case 409: "This changed in the meantime. Open it again and try once more."
        case 413: "This is too large to send. Use a smaller picture or less text."
        case 422: "Check what you entered and try again."
        case 429: "That was a lot of tries. Wait a minute and try again."
        default: "Vayad can’t do this right now. Try again in a moment."
        }
    }

    /// Texts the service writes for developers. People get our own words instead.
    private static let technical: Set = ["Request too large", "Method Not Allowed", "Internal server error"]

    /// Reads the Vayad service's own explanation out of a refusal.
    static func refused(_ status: Int, _ body: Data) -> APIError {
        struct Refusal: Decodable { let detail: String }
        let words = (try? JSONDecoder().decode(Refusal.self, from: body))?.detail.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return .server(status, words.isEmpty || words.count > 300 || isTechnical(words) ? nil : words)
    }

    /// "Complete draft storage is unavailable" is a note for a log. A sentence for people ends with a full stop or
    /// says what to do.
    private static func isTechnical(_ words: String) -> Bool {
        technical.contains(words) || (!words.hasSuffix(".") && ["unavailable", " required", "invalid ", "not found", "conflict"]
            .contains { words.lowercased().contains($0) })
    }
}

extension APIError: Equatable {
    /// Two refusals with the same status are the same reason. Their words are only for people.
    static func == (left: APIError, right: APIError) -> Bool {
        switch (left, right) {
        case (.server(let one, _), .server(let other, _)): one == other
        case (.validation(let one), .validation(let other)): one == other
        case (.offline, .offline), (.decoding, .decoding): true
        default: false
        }
    }
}

/// Reads the public catalogs of the Vayad service. AccountService makes every request that needs a sign-in.
struct APIClient: Sendable {
    let baseURL: URL
    var session: URLSession = URLSession(configuration: .ephemeral)

    static let live: APIClient = {
        let configured = Bundle.main.object(forInfoDictionaryKey: "VayadAPIBaseURL") as? String
        #if DEBUG
        let loopbackAllowed = true
        #else
        let loopbackAllowed = false
        #endif
        return APIClient(baseURL: resolvedOrigin(configured, allowLoopback: loopbackAllowed))
    }()

    static func resolvedOrigin(_ configured: String?, allowLoopback: Bool) -> URL {
        let fallback = URL(string: allowLoopback ? "http://127.0.0.1:8765" : "https://vayad.nasrinai.com")!
        guard let configured, let origin = URLComponents(string: configured),
              let host = origin.host, !host.isEmpty, origin.user == nil, origin.password == nil,
              origin.query == nil, origin.fragment == nil,
              origin.path.isEmpty || origin.path == "/",
              let url = origin.url else { return fallback }
        if origin.scheme == "https" { return url }
        if allowLoopback && origin.scheme == "http" && host == "127.0.0.1" { return url }
        return fallback
    }

    private static let decoder: JSONDecoder = {
        let d = JSONDecoder()
        d.keyDecodingStrategy = .convertFromSnakeCase
        return d
    }()

    func get<T: Decodable>(_ path: String, as type: T.Type = T.self) async throws -> T {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.cachePolicy = .reloadIgnoringLocalCacheData
        request.timeoutInterval = 10
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError where error.code == .notConnectedToInternet || error.code == .networkConnectionLost {
            throw APIError.offline
        }
        guard let http = response as? HTTPURLResponse else { throw APIError.decoding }
        guard (200..<300).contains(http.statusCode) else { throw APIError.refused(http.statusCode, data) }
        do { return try Self.decoder.decode(T.self, from: data) } catch { throw APIError.decoding }
    }
}

struct DraftLineInput: Encodable, Sendable {
    let description: String
    let quantity: String
    let unit: String
    let unit_price: String
    let discount_percent: String
    let tax_percent: String
}

struct DraftInput: Encodable, Sendable {
    let currency: String
    let items: [DraftLineInput]
}

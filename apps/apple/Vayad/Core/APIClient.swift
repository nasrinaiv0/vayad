import Foundation

enum APIError: LocalizedError, Equatable {
    case notFound
    case validation(String)
    case server(Int)
    case offline
    case decoding

    var errorDescription: String? {
        switch self {
        case .notFound: "Not found."
        case .validation(let message): message
        case .server(let status): "The service returned an error (\(status)). Try again."
        case .offline: "You're offline. Check your connection and try again."
        case .decoding: "Unexpected response from the service."
        }
    }
}

/// Typed client for the Vayad Python API. The service is authoritative for every total;
/// the app never computes financial values itself.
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
        return try await send(request)
    }

    /// Raw JSON passthrough (no key conversion), for values echoed back to the server unchanged.
    func getRaw(_ path: String) async throws -> Data {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.timeoutInterval = 10
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else { throw APIError.server((response as? HTTPURLResponse)?.statusCode ?? 0) }
        return data
    }

    func post<Body: Encodable, T: Decodable>(_ path: String, body: Body, as type: T.Type = T.self) async throws -> T {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.timeoutInterval = 10
        request.httpBody = try JSONEncoder().encode(body)
        return try await send(request)
    }

    private func send<T: Decodable>(_ request: URLRequest) async throws -> T {
        let data: Data
        let response: URLResponse
        do {
            (data, response) = try await session.data(for: request)
        } catch let error as URLError where error.code == .notConnectedToInternet || error.code == .networkConnectionLost {
            throw APIError.offline
        }
        guard let http = response as? HTTPURLResponse else { throw APIError.decoding }
        switch http.statusCode {
        case 200..<300:
            do { return try Self.decoder.decode(T.self, from: data) } catch { throw APIError.decoding }
        case 404: throw APIError.notFound
        case 422:
            let detail = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["detail"] as? String
            throw APIError.validation(detail == "Invalid draft input" || detail == nil ? "Check quantities, prices and percentages." : detail!)
        default: throw APIError.server(http.statusCode)
        }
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

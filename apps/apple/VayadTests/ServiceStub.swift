import Foundation
@testable import Vayad

/// Answers requests inside the test, so nothing reaches the network.
final class ServiceStub: URLProtocol, @unchecked Sendable {
    struct Answer: Sendable {
        /// 0 never answers, like a service that hangs.
        var status = 200
        var body = ""
        var type = "application/json"
    }
    struct Seen: Sendable {
        let request: URLRequest
        let body: Data
        var token: String? { request.value(forHTTPHeaderField: "Authorization") }
        var json: [String: Any]? { try? JSONSerialization.jsonObject(with: body) as? [String: Any] }
    }
    typealias Handler = @Sendable (Seen) throws -> Answer

    private final class Desk: @unchecked Sendable {
        private let lock = NSLock()
        private var handler: Handler = { _ in Answer(status: 500) }
        private var seen: [Seen] = []

        func open(_ handler: @escaping Handler) {
            lock.withLock { self.handler = handler; seen = [] }
        }
        func take(_ request: Seen) -> Handler {
            lock.withLock { seen.append(request); return handler }
        }
        var requests: [Seen] { lock.withLock { seen } }
    }
    private static let desk = Desk()
    static var requests: [Seen] { desk.requests }

    /// A service whose requests end in `handler`.
    static func service(_ handler: @escaping Handler) -> AccountService {
        desk.open(handler)
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ServiceStub.self]
        return AccountService(key: "sb_publishable_test", session: URLSession(configuration: configuration))
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        let seen = Seen(request: request, body: request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data())
        do {
            let answer = try Self.desk.take(seen)(seen)
            guard answer.status != 0 else { return }
            guard let url = request.url, let head = HTTPURLResponse(url: url, statusCode: answer.status, httpVersion: "HTTP/1.1",
                                                                    headerFields: ["Content-Type": answer.type]) else { return }
            client?.urlProtocol(self, didReceive: head, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(answer.body.utf8))
            client?.urlProtocolDidFinishLoading(self)
        } catch {
            client?.urlProtocol(self, didFailWithError: error)
        }
    }

    /// The system hands a protocol the body as a stream.
    private static func read(_ stream: InputStream) -> Data {
        stream.open()
        defer { stream.close() }
        var data = Data(), buffer = [UInt8](repeating: 0, count: 65_536)
        while stream.hasBytesAvailable {
            let count = stream.read(&buffer, maxLength: buffer.count)
            guard count > 0 else { break }
            data.append(contentsOf: buffer.prefix(count))
        }
        return data
    }
}

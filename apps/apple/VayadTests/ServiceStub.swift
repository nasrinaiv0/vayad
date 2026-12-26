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

    /// Every service has a list and answers of its own. Pages of an earlier test may still ask for something,
    /// and that must neither count in the next test nor get its answers.
    private final class Desk: @unchecked Sendable {
        private let lock = NSLock()
        private let handler: Handler
        private var seen: [Seen] = []

        init(_ handler: @escaping Handler) { self.handler = handler }
        func answer(_ request: Seen) throws -> Answer {
            lock.withLock { seen.append(request) }
            return try handler(request)
        }
        var requests: [Seen] { lock.withLock { seen } }
    }
    private final class Desks: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [Desk] = []

        func open(_ handler: @escaping Handler) -> String {
            lock.withLock { all.append(Desk(handler)); return String(all.count - 1) }
        }
        /// Linux drops the header that says which service was asked. No page stays open there, so the newest one is right.
        func desk(_ number: String?) -> Desk? {
            lock.withLock { number.flatMap { Int($0) }.map { all[$0] } ?? all.last }
        }
    }
    private static let desks = Desks()
    private static let number = "X-Test-Service"
    /// What the newest service was asked.
    static var requests: [Seen] { desks.desk(nil)?.requests ?? [] }

    /// A service whose requests end in `handler`.
    static func service(_ handler: @escaping Handler) -> AccountService {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [ServiceStub.self]
        configuration.httpAdditionalHeaders = [number: desks.open(handler)]
        return AccountService(key: "sb_publishable_test", session: URLSession(configuration: configuration))
    }

    override class func canInit(with request: URLRequest) -> Bool { true }
    override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
    override func stopLoading() {}

    override func startLoading() {
        var asked = request
        asked.setValue(nil, forHTTPHeaderField: Self.number)
        let seen = Seen(request: asked, body: request.httpBody ?? request.httpBodyStream.map(Self.read) ?? Data())
        do {
            guard let desk = Self.desks.desk(request.value(forHTTPHeaderField: Self.number)) else { throw URLError(.unsupportedURL) }
            let answer = try desk.answer(seen)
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

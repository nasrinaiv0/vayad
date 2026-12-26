import XCTest
@testable import Vayad

final class ClientTests: XCTestCase {
    private let owner = UUID(), client = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: owner, email: nil, factors: nil))
    }

    private func page(design: String = "null") -> String {
        """
        {"id":"\(client)","name":"River Lane Studio","email":"","design":\(design),"estimate_count":1,
         "money":[{"currency":"PHP","collected":"500.00","due":"0.00","overdue":"0.00"}],
         "estimates":[{"id":"\(client)","number":null,"issue_date":"2026-12-01","due_date":"2026-12-20","currency":"PHP","total":"500.00","balance":"0.00","state":"paid"}],
         "activity":[{"kind":"payment","at":"2026-12-24T08:00:00Z","label":"Invoice","currency":"PHP","amount":"500.00","paid_on":"2026-12-23","payment_id":"\(client)"}]}
        """
    }

    func testTheDirectoryIsSearchedPageByPage() async throws {
        let rows = (0..<51).map { "{\"id\":\"\(UUID())\",\"name\":\"Client \($0)\",\"email\":\"\"}" }.joined(separator: ",")
        let found = try await ServiceStub.service { _ in .init(body: "[\(rows)]") }.contacts(matching: " 100%_é & co ", page: 1, grant: grant)
        XCTAssertEqual(found.contacts.count, 50)
        XCTAssertTrue(found.hasMore)
        let url = try XCTUnwrap(ServiceStub.requests.last?.request.url)
        let query = try XCTUnwrap(URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems)
        func value(_ name: String) -> String? { query.first { $0.name == name }?.value }
        XCTAssertEqual(value("name"), #"ilike.%100\%\_é & co%"#)
        XCTAssertEqual(value("owner_id"), "eq." + owner.uuidString.lowercased())
        XCTAssertEqual(value("workspace_id"), "is.null")
        XCTAssertEqual(value("offset"), "50")
        XCTAssertEqual(query.count, 7)
    }

    /// The web app says the same in its list.
    func testARowSaysHowToReachTheClient() async throws {
        let rows = """
        [{"id":"\(UUID())","name":"Dirk","email":"dirk@example.com","phone":"+639170000001"},
         {"id":"\(UUID())","name":"Haven Interiors","email":"","phone":"+639170000001"},
         {"id":"\(UUID())","name":"Riverside Books","email":"","phone":""}]
        """
        let found = try await ServiceStub.service { _ in .init(body: rows) }.contacts(grant: grant)
        XCTAssertEqual(found.contacts.map(\.reach), ["dirk@example.com", "+63 917 000 0001", nil])
        XCTAssertEqual(ServiceStub.requests.last?.request.url?.query?.contains("select=id,name,email,phone&"), true)
        let card = ClientCard(name: "Dirk", phone: "+639170000001")
        XCTAssertEqual(Contact(card).reach, "+63 917 000 0001")
        XCTAssertEqual(Contact(card).id, card.id)
    }

    func testAChangeCountsOnlyWhenTheDatabaseReturnsTheRow() async throws {
        let contact = Contact(id: client, name: "Harbor Café", email: "hello@harbor.example")
        let row = "[{\"id\":\"\(client)\",\"name\":\"Harbor Café\",\"email\":\"hello@harbor.example\"}]"
        let service = ServiceStub.service { _ in .init(body: row) }
        try await service.addContact(contact, grant: grant)
        try await service.changeContact(contact, grant: grant)
        try await service.deleteContact(client, grant: grant)
        XCTAssertEqual(ServiceStub.requests.map(\.request.httpMethod), ["POST", "PATCH", "DELETE"])
        XCTAssertEqual(ServiceStub.requests.map { $0.json?.keys.sorted() }, [["email", "id", "name"], ["email", "name"], nil])
        for request in ServiceStub.requests.dropFirst() {
            XCTAssertEqual(request.request.url?.query?.contains("&id=eq.\(client.uuidString.lowercased())"), true)
        }
        do {
            try await ServiceStub.service { _ in .init(body: "[]") }.deleteContact(client, grant: grant)
            XCTFail("Nothing was deleted")
        } catch { XCTAssertEqual(error as? APIError, .server(404)) }
    }

    func testOnePaymentIsSentAgainUnderTheSameNumber() async throws {
        let body = page()
        let service = ServiceStub.service { _ in .init(body: body) }
        let payment = ReceivedPayment(estimate_id: client, amount: "500.00", paid_on: "2026-12-23")
        let profile = try await service.record(payment, for: client, grant: grant)
        _ = try await service.record(payment, for: client, grant: grant)
        XCTAssertEqual(Set(ServiceStub.requests.map { $0.json?["id"] as? String }), [payment.id.uuidString])
        XCTAssertEqual(ServiceStub.requests.last?.request.url?.query, "today=" + Dates.today())
        XCTAssertEqual(profile.activity.first?.paid_on, "2026-12-23")
        _ = try await service.removePayment(XCTUnwrap(profile.activity.first?.payment_id), of: client, grant: grant)
        XCTAssertEqual(ServiceStub.requests.last?.request.httpMethod, "DELETE")
        do {
            _ = try await service.client(UUID(), grant: grant)
            XCTFail("Another client's page")
        } catch { XCTAssertEqual(error as? APIError, .decoding) }
    }

    func testAClientsDesignIsReadAndWritten() async throws {
        let design = ClientDesign(design: try PremiumCollection.bundled()[0])
        let body = page(design: String(decoding: try AccountService.json(design), as: UTF8.self))
        let read = try await ServiceStub.service { _ in .init(body: body) }.client(client, grant: grant)
        XCTAssertEqual(read.design, design)

        let newer = page(design: #"{"design":{"version":2}}"#)
        let unknown = try await ServiceStub.service { _ in .init(body: newer) }.client(client, grant: grant)
        XCTAssertNil(unknown.design, "The money still shows")
        XCTAssertEqual(unknown.money.first?.collected, "500.00")

        try await ServiceStub.service { _ in .init(status: 204, type: "") }.changeDesign(ClientDesign(background: "x"), of: client, grant: grant)
        XCTAssertEqual(String(decoding: try XCTUnwrap(ServiceStub.requests.last).body, as: UTF8.self), #"{"design":null}"#)

        let id = client
        let named = try await ServiceStub.service { _ in .init(body: "{\"id\":\"\(id)\",\"name\":\"River Lane Studio\",\"created\":true}") }
            .keepDesign(design, for: "River Lane Studio", grant: grant)
        XCTAssertEqual(named, client)
    }
}

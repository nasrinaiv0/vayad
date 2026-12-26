import XCTest
@testable import Vayad

@MainActor final class AppSearchTests: XCTestCase {
    private let person = UUID()
    private var grant: AccountService.Grant {
        .init(access_token: "fixture", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: nil, factors: nil))
    }

    private func titles(_ groups: [SearchGroup]) -> [String] { groups.map(\.title) }

    private func actions(_ desk: SearchDesk, premium: Bool = true, open: Bool = false) -> [SearchAction] {
        desk.groups(premium: premium, hasOpenInvoice: open, for: .init()).flatMap(\.results).compactMap {
            if case .action(let action) = $0 { action } else { nil }
        }
    }

    func testBeforeTypingItOffersWhatVayadCanDo() {
        let desk = SearchDesk()
        XCTAssertEqual(titles(desk.groups(premium: true, hasOpenInvoice: false, for: .init())), ["Actions"])
        XCTAssertEqual(actions(desk), [.newInvoice, .invoices, .templates, .clients, .reminders, .help])
        XCTAssertEqual(actions(desk, premium: false, open: true), [.resume, .newInvoice, .invoices, .templates, .clients, .help],
                       "Free has no reminders, and an open invoice comes first")
    }

    func testActionsAnswerToTheirNamesAndKeywords() {
        let desk = SearchDesk()
        desk.words = " schedule "
        XCTAssertEqual(actions(desk), [.reminders])
        desk.words = "INVOICE"
        XCTAssertEqual(actions(desk), [.newInvoice, .invoices, .templates])
        desk.words = "archive"
        XCTAssertEqual(actions(desk), [.invoices])
        desk.words = "create"
        XCTAssertEqual(actions(desk), [.newInvoice])
        desk.words = "resume"
        XCTAssertEqual(actions(desk, open: true), [.resume])
        desk.words = "zebra"
        XCTAssertTrue(desk.groups(premium: true, hasOpenInvoice: true, for: .init()).isEmpty)
    }

    func testClientsAndInvoicesComeFirstAndSettingsLast() async throws {
        let one = UUID(), two = UUID(), invoice = UUID()
        let service = ServiceStub.service { seen in
            let url = try XCTUnwrap(seen.request.url)
            let query = url.query(percentEncoded: false) ?? ""
            switch url.path {
            case "/rest/v1/workspace_clients":
                XCTAssertTrue(query.contains("limit=5"))
                return .init(body: query.contains("name=ilike.%terms%")
                    ? "[{\"id\":\"\(one)\",\"name\":\"Terms & Co\",\"email\":\"\"}]"
                    : "[{\"id\":\"\(one)\",\"name\":\"Terms & Co\",\"email\":\"\"},{\"id\":\"\(two)\",\"name\":\"Dirk\",\"email\":\"terms@nasrinai.example\"}]")
            case "/api/v1/personal/invoices":
                XCTAssertTrue(query.contains("state=all") && query.contains("find=terms") && query.contains("today=2"))
                return .init(body: """
                    {"invoices":[{"id":"\(invoice)","root_id":"\(invoice)","number":null,"client_id":null,"client_name":"","issue_date":"2026-12-01",
                      "due_date":"2026-12-28","currency":"PHP","total":"6000.00","balance":"6000.00","state":"open","saved_at":"2026-12-01T08:00:00Z"}],"next":null}
                    """)
            default: return .init(status: 404, body: "{}")
            }
        }
        let desk = SearchDesk()
        desk.words = "terms"
        await desk.look(service, grant, withInvoices: true)
        let groups = desk.groups(premium: true, hasOpenInvoice: false, for: .init())
        XCTAssertEqual(titles(groups), ["Clients", "Invoices", "Settings"])
        XCTAssertEqual(groups[0].results.map(\.id), ["client \(one.uuidString)", "client \(two.uuidString)"], "Nobody is shown twice")
        guard case .invoice(let found)? = groups[1].results.first else { return XCTFail("No invoice") }
        XCTAssertEqual([found.client, found.name], ["No client yet", "No number yet"])
        XCTAssertTrue(found.amount.contains("6,000.00"))
        // Clearing the field takes the answers away at once.
        desk.words = ""
        XCTAssertEqual(titles(desk.groups(premium: true, hasOpenInvoice: false, for: .init())), ["Actions"])
        await desk.look(service, grant, withInvoices: true)
        XCTAssertEqual(desk.state, .idle)
    }

    func testSpecialCharactersStayInTheQuestion() async throws {
        let service = ServiceStub.service { _ in .init(body: "[]") }
        let desk = SearchDesk()
        desk.words = "50%_&owner"
        await desk.look(service, grant, withInvoices: false)
        XCTAssertEqual(desk.state, .ready(.init()))
        let asked = ServiceStub.requests.compactMap { $0.request.url?.absoluteString }
        XCTAssertEqual(asked.count, 2)
        XCTAssertTrue(asked.allSatisfy { $0.contains("=ilike.%2550%5C%25%5C%5F%26owner%25&order=") && !$0.contains("invoices") })
    }

    func testAFailedSearchIsSaidAndAnEarlierOneIsForgotten() async {
        let desk = SearchDesk()
        desk.words = "Dirk"
        await desk.look(ServiceStub.service { _ in .init(status: 500) }, grant, withInvoices: true)
        XCTAssertEqual(desk.state, .failed)
        let slow = Task { await desk.look(ServiceStub.service { _ in .init(body: "[]") }, grant, withInvoices: false) }
        slow.cancel()
        await slow.value
        XCTAssertNotEqual(desk.state, .ready(.init()), "New words end the search before them")
    }

    func testFreeSearchesOnThisDevice() {
        let desk = SearchDesk()
        desk.words = "RIVER"
        desk.look(onDevice: [ClientCard(name: "River Lane Studio"), ClientCard(name: "Dirk", email: "dirk@river.example"), ClientCard(name: "Maria Santos")])
        guard case .ready(let found) = desk.state else { return XCTFail("Not found") }
        XCTAssertEqual(found.clients.map(\.name), ["River Lane Studio", "Dirk"])
    }
}

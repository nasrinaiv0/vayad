import XCTest
@testable import Vayad

final class InvoiceBookTests: XCTestCase {
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil))
    }
    private static func row(_ number: String, id: UUID = UUID(), root: UUID = UUID(), client: String = "Dirk", balance: String = "100.00", state: String = "due") -> String {
        """
        {"id":"\(id)","root_id":"\(root)","number":"\(number)","client_id":null,"client_name":"\(client)","issue_date":"2026-12-01","due_date":"2026-12-31",
         "currency":"PHP","total":"100.00","balance":"\(balance)","state":"\(state)","saved_at":"2026-12-01T08:00:00Z"}
        """
    }
    private static func page(_ rows: [String], next: UUID? = nil) -> ServiceStub.Answer {
        .init(body: #"{"invoices":["# + rows.joined(separator: ",") + #"],"next":"# + (next.map { "\"\($0)\"" } ?? "null") + "}")
    }
    private static func query(_ seen: ServiceStub.Seen) -> String { seen.request.url?.query(percentEncoded: false) ?? "" }

    func testALineSaysWhenAndHowMuch() {
        func line(_ due: String, _ state: ClientProfile.Estimate.State = .due, balance: String? = "100.00") -> InvoiceLine {
            InvoiceLine(number: "INV-0103", client: "Dirk", issued: "2026-12-01", due: due, currency: "PHP", total: balance == nil ? nil : "100.00", balance: balance, state: state)
        }
        let today = "2026-12-26"
        for (due, words) in ["2026-12-23": "3 days late", "2026-12-25": "1 day late", "2026-12-26": "Due today", "2026-12-27": "Due tomorrow",
                             "2027-02-24": "Due in 60 days", "2027-02-25": "Due Feb 25, 2027"] {
            XCTAssertEqual(line(due).when(today), words)
        }
        XCTAssertEqual(line("2026-12-23", .paid).when(today), "Dec 1, 2026")
        XCTAssertEqual(line(today).amount, Money.format(string: "100.00", currency: "PHP"))
        XCTAssertEqual(line(today, .partly_paid, balance: "40.00").amount, Money.format(string: "40.00", currency: "PHP") + " left")
        XCTAssertEqual(line(today, .paid, balance: "0.00").amount, Money.format(string: "100.00", currency: "PHP"))
        XCTAssertNil(line(today, balance: nil).amount)
    }

    @MainActor func testEachChoiceAsksForItsOwnInvoices() async {
        let service = ServiceStub.service { seen in
            Self.query(seen).contains("state=overdue") ? Self.page([Self.row("INV-0101", state: "overdue")]) : Self.page([Self.row("INV-0102"), Self.row("INV-0101")])
        }
        let book = InvoiceBook()
        await book.load(service, grant)
        XCTAssertEqual(book.rows.map(\.number), ["INV-0102", "INV-0101"])
        XCTAssertEqual(Self.query(ServiceStub.requests.last!), "today=\(Dates.today())&state=all")
        book.show(.overdue)
        guard case .loading = book.state else { return XCTFail("Nothing is known of this choice yet") }
        await book.load(service, grant)
        XCTAssertEqual(book.rows.map(\.state), [.overdue])
        book.show(.all)
        XCTAssertEqual(book.rows.count, 2, "Known rows are back at once")
        book.show(.due)
        book.words = " Café & co\u{7} "
        await book.load(service, grant)
        XCTAssertEqual(ServiceStub.requests.last?.request.url?.query?.contains("state=open&find=Caf%C3%A9%20%26%20co"), true)
    }

    @MainActor func testAnAmountOnHomeOpensAllOfItsInvoices() async {
        let service = ServiceStub.service { _ in Self.page([Self.row("INV-0102")]) }
        let book = InvoiceBook()
        book.words = "Dirk"
        await book.load(service, grant)
        book.open(.overdue)
        XCTAssertEqual(book.choice, .overdue)
        await book.load(service, grant)
        XCTAssertEqual(Self.query(ServiceStub.requests.last!), "today=\(Dates.today())&state=overdue")
    }

    @MainActor func testMoreRowsFollowTheLastOne() async {
        let last = UUID(), root = UUID()
        let service = ServiceStub.service { seen in
            Self.query(seen).contains("after=" + last.uuidString.lowercased()) ? Self.page([Self.row("INV-0102", root: root), Self.row("INV-0100")])
                : Self.page([Self.row("INV-0102", root: root), Self.row("INV-0101", id: last)], next: last)
        }
        let book = InvoiceBook()
        await book.load(service, grant)
        XCTAssertEqual(book.next, last)
        await book.more(service, grant)
        XCTAssertEqual(book.rows.map(\.number), ["INV-0102", "INV-0101", "INV-0100"], "An invoice that moved to the top is not listed twice")
        XCTAssertNil(book.next)
        await book.load(service, grant)
        XCTAssertEqual(book.rows.count, 3, "Reading again keeps as many rows")
    }

    @MainActor func testAPlaceThatIsGoneReadsTheListAgain() async {
        let last = UUID()
        let service = ServiceStub.service { seen in
            Self.query(seen).contains("after=") ? .init(status: 404, body: #"{"detail":"Your invoices changed. Open the list again."}"#)
                : Self.page([Self.row("INV-0101", id: last)], next: last)
        }
        let book = InvoiceBook()
        await book.load(service, grant)
        await book.more(service, grant)
        XCTAssertEqual(book.rows.count, 1)
        XCTAssertEqual(book.message, "")
        XCTAssertFalse(book.isAdding)
    }

    @MainActor func testArchivingCanBeTakenBack() async throws {
        let id = UUID()
        let service = ServiceStub.service { seen in
            let moves = ServiceStub.requests.filter { $0.request.httpMethod != "GET" }.count
            return seen.request.httpMethod == "GET" ? Self.page(moves == 1 ? [] : [Self.row("INV-0101", id: id)]) : .init(body: "[{\"draft_id\":\"\(id)\"}]")
        }
        let book = InvoiceBook()
        await book.load(service, grant)
        await book.move(try XCTUnwrap(book.rows.first), service, grant)
        XCTAssertTrue(book.rows.isEmpty)
        XCTAssertEqual(book.moved?.words, "Invoice archived. Any planned reminders stop, and a repeating schedule goes on.")
        await book.undo(service, grant)
        XCTAssertEqual(book.rows.map(\.id), [id])
        XCTAssertNil(book.moved)
    }

    @MainActor func testAnUnconfirmedMoveReadsTheListAgain() async throws {
        let service = ServiceStub.service { $0.request.httpMethod == "GET" ? Self.page([Self.row("INV-0101")]) : .init(status: 503) }
        let book = InvoiceBook()
        await book.load(service, grant)
        await book.move(try XCTUnwrap(book.rows.first), service, grant)
        XCTAssertEqual(book.rows.count, 1)
        XCTAssertEqual(book.message, "We couldn’t confirm the move. The list was read again, so check it first.")
        XCTAssertNil(book.moved)
    }

    @MainActor func testDeletingSaysWhatHappened() async throws {
        let answer = ServiceStub.service { $0.request.httpMethod == "GET" ? Self.page([Self.row("INV-0101")]) : .init(status: 409) }
        let book = InvoiceBook()
        await book.load(answer, grant)
        let refused = await book.delete(try XCTUnwrap(book.rows.first), answer, grant)
        XCTAssertFalse(refused)
        XCTAssertEqual(book.message, "This invoice was changed or deleted somewhere else. Nothing was deleted here.")
        let service = ServiceStub.service { $0.request.httpMethod == "GET" ? Self.page([]) : .init(status: 204, type: "") }
        let done = await book.delete(try XCTUnwrap(book.rows.first), service, grant)
        XCTAssertTrue(done)
        XCTAssertTrue(book.isEmpty)
    }

    @MainActor func testAFailedRefreshKeepsTheRows() async {
        let down = ServiceStub.service { _ in .init(status: 503) }
        let book = InvoiceBook()
        await book.load(down, grant)
        guard case .failed("Your invoices couldn’t be loaded.") = book.state else { return XCTFail("Nothing was loaded") }
        await book.load(ServiceStub.service { _ in Self.page([Self.row("INV-0101")]) }, grant)
        await book.load(ServiceStub.service { _ in Self.page([Self.row("INV-0101", balance: "a lot")]) }, grant)
        XCTAssertEqual(book.rows.count, 1, "An answer that can't be read replaces nothing")
        XCTAssertFalse(book.message.isEmpty)
    }

    @MainActor func testOlderRecordsAreReadApart() async {
        let service = ServiceStub.service { _ in
            .init(body: "[{\"id\":\"\(UUID())\",\"currency\":\"PHP\",\"created_at\":\"2026-08-01T08:00:00Z\",\"items\":[{\"quantity\":\"1\",\"unit_price\":\"5.00\"}],\"archive\":null,\"document\":null}]")
        }
        let book = InvoiceBook()
        await book.loadOlder(every: false, service, grant)
        XCTAssertEqual(book.older.count, 1)
        XCTAssertFalse(book.isRead, "The invoices themselves are still on their way")
        XCTAssertTrue(Self.query(ServiceStub.requests.last!).contains("&archive=is.null&document=is.null&"))
        await book.loadOlder(every: true, service, grant)
        XCTAssertTrue(book.isRead)
        XCTAssertFalse(Self.query(ServiceStub.requests.last!).contains("document"))
    }

    @MainActor func testTheInvoiceOnThisDeviceIsALineToo() {
        let owner = AccountService.Grant(access_token: "", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil))
        let draft = DraftStore(grant: owner, service: ServiceStub.service { _ in .init(status: 503) },
                               disk: DraftDisk(folder: FileManager.default.temporaryDirectory.appending(path: "book-" + UUID().uuidString)))
        draft.clientName = "Dirk"
        XCTAssertEqual(draft.line.client, "Dirk")
        XCTAssertEqual(draft.line.number, "INV-0001")
        XCTAssertNil(draft.line.amount, "Only the service adds up")
        XCTAssertEqual(draft.line.state, .due)
    }
}

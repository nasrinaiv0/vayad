import XCTest
@testable import Vayad

/// What this device understands without asking anyone. The web app has the same rules (features/chat/proposal.ts).
final class AriesRequestTests: XCTestCase {
    private let english = Locale(identifier: "en_PH")

    private func read(_ text: String, clients: [String] = []) -> AriesRequest {
        AriesRequest.read(text, clients: clients, currencies: ["PHP", "USD", "EUR"], today: Dates.day("2026-12-24")!, locale: english)
    }
    private func invoice(_ text: String, clients: [String] = [], line: UInt = #line) throws -> InvoiceIdea {
        guard case .invoice(let idea) = read(text, clients: clients) else {
            XCTFail("Not an invoice: \(text)", line: line)
            throw APIError.decoding
        }
        return idea
    }

    /// The sentences that the web app reads too (contracts/messages/requests.json).
    private struct Shared: Decodable {
        struct Request: Decodable {
            let text, client: String
            let item, quantity, price, currency: String?
            let terms: Int?
            let asks: [String]?
            let clear: Bool
        }
        let clients: [String]
        let requests: [Request]
        let other: [String]
    }

    func testTheSharedSentencesMeanTheSameHere() throws {
        let url = try XCTUnwrap(Bundle(for: AriesRequestTests.self).url(forResource: "requests", withExtension: "json"))
        let shared = try JSONDecoder().decode(Shared.self, from: Data(contentsOf: url))
        XCTAssertGreaterThan(shared.requests.count, 15)
        func request(_ text: String) -> AriesRequest {
            AriesRequest.read(text, clients: shared.clients, today: Dates.day("2026-12-24")!, locale: english)
        }
        for one in shared.requests {
            let found = request(one.text)
            guard case .invoice(let idea) = found else { XCTFail("Not an invoice: \(one.text)"); continue }
            let item = idea.items.first
            XCTAssertEqual(idea.client, one.client, one.text)
            XCTAssertEqual(item?.price, one.price, one.text)
            // A currency that is the usual one doesn't have to be said.
            XCTAssertEqual(idea.currency ?? "PHP", one.currency ?? "PHP", one.text)
            XCTAssertEqual(idea.termsDays, one.terms, one.text)
            if let wanted = one.item { XCTAssertEqual(item?.description, wanted, one.text) }
            if let wanted = one.quantity { XCTAssertEqual(item?.quantity, wanted, one.text) }
            XCTAssertEqual(DeviceAnswer(to: one.text, found).isClear, one.clear, one.text)
            if let asks = one.asks { XCTAssertEqual(idea.checks.map(\.question), asks, one.text) }
            else { XCTAssertEqual(idea.checks.filter { $0 != .client }.isEmpty, one.clear, "\(one.text): \(idea.checks)") }
        }
        for text in shared.other {
            if case .invoice = request(text) { XCTFail("This is no invoice: \(text)") }
        }
    }

    func testAnInvoiceIsReadFromOneSentence() throws {
        let example = try invoice("Invoice for Horizon Studio, 3 hours x 1500")
        XCTAssertEqual(example.client, "Horizon Studio")
        XCTAssertEqual(example.items, [.init(description: "Services", quantity: "3", unit: "hours", price: "1500")])
        XCTAssertEqual(example.checks, [])
        XCTAssertTrue(example.isPlain)
        for text in ["bill dirk 3 hours of web design at 1,500, due in 14 days", "Invoice for Dirk, 3 hours of web design × 1500, net 14"] {
            let idea = try invoice(text)
            XCTAssertEqual(idea.client, "Dirk", text)
            XCTAssertEqual(idea.items, [.init(description: "Web Design", quantity: "3", unit: "hours", price: "1500")], text)
            XCTAssertEqual(idea.termsDays, 14, text)
            XCTAssertTrue(idea.isPlain, text)
        }
        let euros = try invoice("Create a logo design invoice for Dirk for €900")
        XCTAssertEqual([euros.client, euros.items[0].description, euros.items[0].price, euros.currency], ["Dirk", "Logo Design", "900", "EUR"])
    }

    func testWhatALineSaysOnTheCard() throws {
        let idea = try invoice("Invoice for Horizon Studio, 3 hours x 1500")
        XCTAssertEqual(idea.sum(of: idea.items[0], usual: "PHP"), "3 hours × " + Money.format(string: "1500", currency: "PHP"))
        XCTAssertEqual(idea.sum(of: .init(description: "Logo", quantity: nil, unit: "", price: nil), usual: "PHP"), "1", "A price is asked for, never made up")
        XCTAssertEqual(idea.sum(of: .init(description: "Print", quantity: "200", unit: "pages", price: "0.0125"), usual: "USD"), "200 pages × 0.0125 USD")
    }

    func testAClientOfTheirOwnIsRecognised() throws {
        XCTAssertEqual(try invoice("invoice river lane studio 2 days x 4000", clients: ["Lane", "River Lane Studio"]).client, "River Lane Studio", "The whole name comes before a part of it")
        XCTAssertEqual(try invoice("invoice river lane studio 2 days x 4000", clients: ["River Lane Studio"]).client, "River Lane Studio")
        XCTAssertEqual(try invoice("Start an invoice, 2 days x 4000", clients: ["Art"]).client, "", "Half a word is not a name")
    }

    func testWhatIsMissingIsAskedAndNothingIsMadeUp() throws {
        let nobody = try invoice("3 hours x 1500")
        XCTAssertEqual(nobody.checks, [.client])
        let noPrice = try invoice("Create an invoice for Dirk")
        XCTAssertEqual([noPrice.client], ["Dirk"])
        XCTAssertTrue(noPrice.items.isEmpty)
        XCTAssertFalse(noPrice.isPlain)
        XCTAssertTrue(try invoice("Create an invoice").isBlank)
        XCTAssertTrue(try invoice("Create a new invoice").isBlank, "\"New\" is not a job")
        let two = try invoice("Invoice for Dirk, 3 hours x 1500 and 2 days x 4000")
        XCTAssertFalse(two.isPlain, "Two jobs need more understanding than fixed rules have")
        XCTAssertTrue(two.checks.contains(.unused("4000")))
    }

    func testALookIsNotAnInvoice() {
        XCTAssertEqual(read("Design a sage green template with gold lines"), .design("sage green template with gold lines"))
        XCTAssertEqual(read("Can you create an art deco background"), .design("art deco background"))
        XCTAssertEqual(read("I want a new template"), .design("new template"))
        guard case .invoice = read("Bill Dirk for a template design, 1 x 500") else { return XCTFail("A price means an invoice") }
    }

    func testPagesAndTheRest() {
        XCTAssertEqual(read("Show my clients"), .page(.clients))
        XCTAssertEqual(read("Which invoices are overdue"), .page(.invoices))
        XCTAssertEqual(read("Open the templates"), .page(.templates))
        XCTAssertEqual(read("Schedule something"), .page(.automation))
        XCTAssertEqual(read("How do I raise my prices"), .unknown)
    }

    func testTheWaysToBeginAreAnsweredHere() {
        for start in DeviceAnswer.Start.allCases {
            let answer = DeviceAnswer(to: start.words, read(start.words))
            XCTAssertTrue(answer.isClear, start.words)
            XCTAssertFalse(answer.text.isEmpty)
        }
        XCTAssertEqual(DeviceAnswer(to: "plan reminders ", .unknown).card, DeviceAnswer.usualReminders)
    }

    func testAnswersOfferTheRightCard() {
        func answer(_ text: String) -> DeviceAnswer { DeviceAnswer(to: text, read(text)) }
        XCTAssertEqual(answer("Create an invoice").card, .blankInvoice)
        XCTAssertTrue(answer("Create an invoice").isClear)
        XCTAssertFalse(answer("Create an invoice for everything that we talked about on the phone").isClear)
        XCTAssertTrue(answer("Invoice for Dirk, 3 hours x 1500").isClear)
        XCTAssertFalse(answer("Is an invoice for Dirk of 3 hours x 1500 fair?").isClear, "A question wants an answer")
        guard case .terms(let options) = answer("Write me a refund policy").card else { return XCTFail("No terms") }
        XCTAssertEqual(options.count, 3)
        XCTAssertEqual(options[0].title, "Refunds and canceling")
        XCTAssertEqual(answer("How should I follow up with a client").card, DeviceAnswer.usualReminders)
        XCTAssertEqual(answer("Show my reminders").card, .page(.automation))
        XCTAssertTrue(answer("Show my reminders").isClear)
        XCTAssertNil(answer("Tell me a story").card)
        XCTAssertFalse(answer("Tell me a story").isClear)
    }

    /// On the web "2 days x 1500,50" became an invoice of 300,100. A comma before two digits is cents everywhere.
    func testADecimalCommaIsNeverReadAsThousands() throws {
        for (text, price) in [("Invoice for Horizon Studio, 2 days x 1500,50", "1500.5"), ("Invoice for Horizon Studio, 2 days x 1.500,50", "1500.5"),
                              ("Invoice for Horizon Studio, 2 days x 1,500.50", "1500.5"), ("Invoice for Horizon Studio, 2 days x 1,500", "1500")] {
            let item = try XCTUnwrap(invoice(text).items.first, text)
            XCTAssertEqual(item.quantity, "2", text)
            XCTAssertEqual(item.price.flatMap { Money.decimal(string: $0, digits: 4) }, Money.decimal(string: price, digits: 4), text)
        }
        // Nobody can tell 1500 from 1.50 here, so no price is guessed.
        XCTAssertNil(try invoice("Invoice for Horizon Studio, 2 days x 1.500").items.first?.price)
    }

    /// "How should I answer a client who says the price is too high?" got "I can take you there." and a button to the clients.
    func testAQuestionForAdviceIsNotAnsweredWithAPage() {
        func answer(_ text: String, ai: Bool = true) -> DeviceAnswer { DeviceAnswer(to: text, read(text), ai: ai) }
        for text in ["How should I answer a client who says the price is too high?", "How do I raise my price with an old client?",
                     "My customer never pays on time and I am tired of it"] {
            XCTAssertNil(answer(text).card, text)
            XCTAssertFalse(answer(text).isClear, text)
            XCTAssertEqual(answer(text).text, "On this device I can write an invoice from one sentence, offer ready-made terms and open pages. Other questions need Aries AI.")
        }
        XCTAssertTrue(answer("Tell me a story", ai: false).text.hasSuffix("Other questions need Aries AI, which isn’t available right now."))
        // Someone who names a page still gets it.
        XCTAssertEqual(answer("Overdue invoices").card, .page(.invoices))
        XCTAssertFalse(answer("Overdue invoices").isClear)
        XCTAssertEqual(answer("Show my clients").card, .page(.clients))
        XCTAssertEqual(answer("Where are my templates?").card, .page(.templates))
        XCTAssertEqual(DeviceAnswer.noDesigns.text, "I can’t make new designs right now. There are ready-made ones in Templates.")
        XCTAssertEqual(DeviceAnswer.noDesigns.card, .page(.templates))
    }

    func testWhatIsWorthReadingAsAnInvoice() {
        for text in ["Invoice Dirk 3 hours of design at 1,500", "Bill Dirk for the logo", "Please charge Dirk 500 for a template design"] {
            XCTAssertTrue(AriesRequest.isBilling(text), text)
        }
        for text in ["Design an invoice", "What should I charge?", "I have a bill to pay", "My client is difficult", "Show the 3 newest clients"] {
            XCTAssertFalse(AriesRequest.isBilling(text), text)
        }
    }

    func testALookIsCheckedAndChanged() {
        for private_ in ["Green, write to dirk@example.com", "Like www.example.com", "Blue 0917 123 4567"] { XCTAssertNotNil(AriesRequest.lookProblem(private_)) }
        XCTAssertNil(AriesRequest.lookProblem("Art deco from 1925 with 2 gold lines"))
        XCTAssertEqual(AriesRequest.refined("", with: " Sage green "), "Sage green")
        XCTAssertEqual(AriesRequest.refined("Sage green leaves. ", with: "make it darker"), "Sage green leaves. make it darker")
        let long = AriesRequest.refined(String(repeating: "sage ", count: 60), with: "darker")
        XCTAssertLessThanOrEqual(long.utf16.count, AriesRequest.longestLook)
        XCTAssertTrue(long.hasSuffix(". darker"))
    }
}

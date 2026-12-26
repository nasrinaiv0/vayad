import XCTest
@testable import Vayad

final class InvoiceIdeaTests: XCTestCase {
    private let sentence = "Invoice Maria 3 hours of design at 1,500, due in 14 days"
    private let english = Locale(identifier: "en_PH")

    private func idea(_ text: String, client: String = "Maria", _ items: [RawInvoice.Item], locale: Locale? = nil) -> InvoiceIdea? {
        InvoiceIdea.grounded(RawInvoice(client: client, items: items), in: text, currencies: ["PHP", "USD", "EUR", "ALL"],
                             today: Dates.day("2026-12-24")!, locale: locale ?? english)
    }
    private func item(_ description: String = "design", _ quantity: String = "", _ unit: String = "", _ price: String = "") -> RawInvoice.Item {
        .init(description: description, quantity: quantity, unit: unit, price: price)
    }

    func testTheExampleSentenceIsFilledIn() throws {
        let found = try XCTUnwrap(idea(sentence, [item("design", "3", "hours", "1,500")]))
        XCTAssertEqual(found.client, "Maria")
        XCTAssertEqual(found.items, [.init(description: "design", quantity: "3", unit: "hours", price: "1500")])
        XCTAssertEqual(found.termsDays, 14)
        XCTAssertNil(found.currency)
        XCTAssertEqual(found.checks, [])
    }

    func testNumbersThatWereNotTypedNeverReachTheForm() throws {
        for (quantity, price) in [("3", "4500"), ("4", "1500"), ("3", "15000"), ("", "14"), ("1500", "3"), ("3", "-1500"), ("3", "1.5e3")] {
            let found = try XCTUnwrap(idea(sentence, [item("design", quantity, "hours", price)]))
            let used = [found.items[0].quantity, found.items[0].price].compactMap { $0 }
            XCTAssertTrue(used.allSatisfy { $0 == "3" || $0 == "1500" }, "\(quantity) × \(price) gave \(used)")
            XCTAssertNotEqual(found.items[0].quantity, "1500")
            XCTAssertNotEqual(found.items[0].price, "3")
            XCTAssertFalse(found.checks.isEmpty, "\(quantity) × \(price) must be pointed out")
        }
    }

    func testOneTypedNumberFillsOneField() throws {
        let found = try XCTUnwrap(idea("Invoice Maria design 1500 and logo", [item("design", "", "", "1500"), item("logo", "", "", "1500")]))
        XCTAssertEqual(found.items.map(\.price), ["1500", nil])
        XCTAssertTrue(found.checks.contains(.price("logo")))
    }

    func testATotalForSeveralIsNotTakenAsThePriceOfEach() throws {
        for text in ["Invoice Maria 4,500 for 3 hours of design", "Invoice Maria 3 hours of design for 4,500", "Invoice Maria 3 hours of design, 4,500 total"] {
            let found = try XCTUnwrap(idea(text, [item("design", "3", "hours", "4,500")]))
            XCTAssertNil(found.items[0].price, text)
            XCTAssertTrue(found.checks.contains(.price("design")), text)
        }
        for text in ["Bill Maria 3 hours of design at 4,500", "Bill Maria 3 hours of design, 4,500 per hour", "Bill Maria 3 hours of design 4,500/hr",
                     "Bill Maria 3 hours of design @ 4,500", "Bill Maria 3 hours of design, 4,500 each"] {
            XCTAssertEqual(try XCTUnwrap(idea(text, [item("design", "3", "hours", "4,500")])).items[0].price, "4500", text)
        }
        XCTAssertEqual(try XCTUnwrap(idea("Bill Maria 4,500 for design", [item("design", "1", "", "4500")])).items[0].price, "4500")
    }

    func testAMissedQuantityNeverTurnsATotalIntoAPrice() throws {
        // The model missed "3 hours" and still offers the whole amount as a price.
        let found = try XCTUnwrap(idea("Bill Maria 3 hours of design, 4,500 total", [item("design", "", "", "4,500")]))
        XCTAssertEqual(found.items[0].price, "4500")
        XCTAssertTrue(found.checks.contains(.unused("3")), "The missed number is named, so the person can correct it")
    }

    func testAmbiguousSeparatorsAreLeftBlank() throws {
        XCTAssertNil(try XCTUnwrap(idea("Bill Maria design at 1.500", [item("design", "", "", "1.500")])).items[0].price)
        XCTAssertEqual(try XCTUnwrap(idea("Bill Maria design at 1.500,50", [item("design", "", "", "1.500,50")],
                                          locale: Locale(identifier: "de_DE"))).items[0].price, "1500.5")
        XCTAssertNil(try XCTUnwrap(idea("Bill Maria design at 1,500", [item("design", "", "", "1,500")],
                                        locale: Locale(identifier: "de_DE"))).items[0].price)
        XCTAssertEqual(try XCTUnwrap(idea("Bill Maria design at 5k", [item("design", "", "", "5000")])).items[0].price, "5000")
        XCTAssertEqual(try XCTUnwrap(idea("Bill Maria three logos at 99.95", [item("logos", "3", "", "99.95")])).items[0].quantity, "3")
    }

    func testDatesPercentagesAndNamesAreNotAmounts() throws {
        for (text, price) in [("Bill Maria design 10% off", "10"), ("Bill Maria design on 12/31", "12"), ("Bill Maria design A4", "4")] {
            XCTAssertNil(try XCTUnwrap(idea(text, [item("design", "", "", price)])).items[0].price, text)
        }
    }

    func testCurrencyComesOnlyFromWhatWasTyped() throws {
        func currency(_ text: String) throws -> (String?, Bool) {
            let found = try XCTUnwrap(idea(text, [item("design", "", "", "500")]))
            return (found.currency, found.checks.contains(.currency))
        }
        XCTAssertTrue(try currency("Bill Maria design ₱500") == ("PHP", false))
        XCTAssertTrue(try currency("Bill Maria design php 500") == ("PHP", false))
        XCTAssertTrue(try currency("Bill Maria design 500 USD") == ("USD", false))
        XCTAssertTrue(try currency("Bill Maria design $500") == (nil, true))
        XCTAssertTrue(try currency("Bill Maria design €500 or $500") == (nil, true))
        XCTAssertTrue(try currency("Bill Maria design for all 500") == (nil, false))
    }

    func testADollarIsClearForSomeoneWhoUsesDollars() {
        func named(_ messages: String..., usual: String) -> [String?] {
            let found = InvoiceIdea.namedCurrency(in: messages, usual: usual)
            return [found.code, found.unclear ? "asks" : nil]
        }
        XCTAssertEqual(named("Bill Dirk $500", usual: "USD"), ["USD", nil])
        XCTAssertEqual(named("Bill Dirk $500", usual: "AUD"), ["AUD", nil])
        XCTAssertEqual(named("Bill Dirk $500", usual: "PHP"), [nil, "asks"])
        XCTAssertEqual(named("Bill Dirk ¥500", usual: "JPY"), ["JPY", nil])
        XCTAssertEqual(named("A logo for €900", "Make it 950", usual: "PHP"), ["EUR", nil], "The last one that was named counts")
        XCTAssertEqual(named("A logo", usual: "PHP"), [nil, nil])
    }

    func testDueWords() throws {
        for (text, days) in [("due in two weeks", 14), ("net 30", 30), ("due today", 0), ("due on receipt", 0), ("due tomorrow", 1),
                             ("payable within 10 days", 10)] as [(String, Int)] {
            XCTAssertEqual(try XCTUnwrap(idea("Bill Maria design 500, \(text)", [item("design", "", "", "500")])).termsDays, days, text)
        }
        let late = try XCTUnwrap(idea("Bill Maria design 500, due in 900 days", [item("design", "", "", "500")]))
        XCTAssertNil(late.termsDays)
        XCTAssertTrue(late.checks.contains(.due))
        XCTAssertNil(try XCTUnwrap(idea("Bill Maria 5 days of design at 500", [item("design", "5", "days", "500")])).termsDays)
    }

    func testMadeUpWordsAreDropped() throws {
        let found = try XCTUnwrap(idea(sentence, client: "Maria Santos", [item("website hosting", "3", "sessions", "1500")]))
        XCTAssertEqual(found.client, "")
        XCTAssertEqual(found.items[0].description, "")
        XCTAssertEqual(found.items[0].unit, "")
        XCTAssertTrue(found.checks.contains(.client))
        XCTAssertNil(idea("Invoice please", client: "", []))
    }

    func testALeftOverNumberIsMentioned() throws {
        let found = try XCTUnwrap(idea("Bill Maria design at 1500 and printing 200", [item("design", "", "", "1500")]))
        XCTAssertEqual(found.checks, [.unused("200")])
    }

    @MainActor func testTheDraftTakesTheIdeaAndNothingIsAddedUp() throws {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)))
        defer { draft.cancel() }
        draft.clientName = "Old"
        draft.senderName = "My studio"
        draft.fill(try XCTUnwrap(idea(sentence + " USD 20", [item("design", "3", "hours", "1,500")])))
        XCTAssertEqual(draft.clientName, "Maria")
        XCTAssertEqual(draft.senderName, "My studio")
        XCTAssertEqual(draft.currency, "USD")
        XCTAssertEqual(draft.termsDays, 14)
        XCTAssertEqual(draft.lines.map(\.quantity), ["3"])
        XCTAssertEqual(draft.lines.map(\.unitPrice), ["1500"])
        XCTAssertEqual(draft.lines.map(\.unit), ["hours"])
    }
}

private struct FakeReader: InvoiceReading {
    var isReady = true
    var answer: @Sendable () async throws -> RawInvoice
    func read(_ text: String) async throws -> RawInvoice { try await answer() }
}

@MainActor final class ChatReadingTests: XCTestCase {
    private let raw = RawInvoice(client: "Maria", items: [.init(description: "design", quantity: "3", unit: "hours", price: "1500")])
    private let sentence = "Invoice Maria 3 hours of design at 1,500, due in 14 days"

    private func settled(_ chats: ChatStore) async throws {
        for _ in 0..<100 where chats.work != nil { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertNil(chats.work)
    }
    private func answer(_ chats: ChatStore) -> ChatMessage.Answer? {
        if case .answer(let answer) = chats.current.messages.last?.content { answer } else { nil }
    }

    func testASentenceBecomesAnInvoiceToReview() async throws {
        let raw = raw
        let chats = ChatStore(reader: FakeReader { raw })
        chats.send(sentence)
        XCTAssertEqual(chats.work, .reading)
        try await settled(chats)
        XCTAssertEqual(chats.current.messages.count, 2)
        XCTAssertEqual(answer(chats)?.source, .reader, "The chat says that Apple Intelligence read it on this device")
        guard case .invoice(let idea) = answer(chats)?.card else { return XCTFail("No invoice to review") }
        XCTAssertEqual(idea.client, "Maria")
        XCTAssertEqual(idea.items.map(\.price), ["1500"])
        XCTAssertEqual(idea.termsDays, 14)
        XCTAssertNil(idea.currency)
    }

    func testAFailureOrASlowModelFallsBackToTheFixedRules() async throws {
        let stores = [ChatStore(reader: FakeReader { throw CancellationError() }),
                      ChatStore(reader: FakeReader { try await Task.sleep(for: .seconds(30)); throw CancellationError() }, patience: .milliseconds(50)),
                      ChatStore(reader: FakeReader(isReady: false) { throw CancellationError() }), ChatStore(reader: nil)]
        for chats in stores {
            chats.send(sentence)
            try await settled(chats)
            XCTAssertEqual(chats.current.messages.count, 2)
            XCTAssertEqual(answer(chats)?.source, .device)
            guard case .invoice(let idea) = answer(chats)?.card else { return XCTFail("Billing for design work is an invoice, not a template") }
            XCTAssertEqual([idea.client, idea.items[0].description, idea.items[0].quantity, idea.items[0].price], ["Maria", "Design", "3", "1500"])
            XCTAssertEqual(idea.termsDays, 14)
        }
    }

    func testAnAnswerStaysInItsOwnChatAndOneMessageIsAnsweredAtATime() async throws {
        let raw = raw
        let chats = ChatStore(reader: FakeReader { try await Task.sleep(for: .milliseconds(80)); return raw })
        chats.send(sentence)
        let first = chats.current.id
        chats.send("Show me the templates")
        XCTAssertEqual(chats.current.messages.count, 1, "The bar shows Stop until the answer is there")
        chats.begin("Show me the templates")
        XCTAssertNotEqual(chats.current.id, first, "A message from a page starts a chat of its own meanwhile")
        XCTAssertEqual(chats.current.messages.map(\.card), [nil, .page(.templates)])
        for _ in 0..<100 where chats.history.first(where: { $0.id == first })?.messages.count != 2 { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(chats.history.first { $0.id == first }?.messages.count, 2)
        XCTAssertEqual(chats.current.messages.count, 2)
    }

    func testAQuestionIsNeverReadAsAnInvoice() async throws {
        let raw = raw
        let chats = ChatStore(reader: FakeReader { raw })
        for question in ["What should I charge a new client for 3 hours of design?", "I want to raise my prices", "Write an invoice"] {
            chats.startNew()
            chats.send(question)
            XCTAssertNil(chats.work, question)
            XCTAssertNotEqual(answer(chats)?.source, .reader)
        }
    }
}

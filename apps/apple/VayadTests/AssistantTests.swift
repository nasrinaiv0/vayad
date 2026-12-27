import XCTest
@testable import Vayad

final class AssistantTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))

    private func answer(card: String) throws -> ChatAnswer {
        try JSONDecoder().decode(ChatAnswer.self, from: Data(#"{"source":"model","text":"Here it is.","card":\#(card),"nothing_done":false}"#.utf8))
    }

    /// The same examples as apps/web/tests/fixtures/private-details.json.
    func testPrivateDetailsAreFoundAndAmountsAreFine() {
        for text in ["My card is 4111 1111 1111 1111", "password: hunter22", "Email mara@example.test about it",
                     "Pay to account number 0012 3456 789", "My TIN 123-456-789-000", "Call +63 917 555 0123",
                     "IBAN GB82 WEST 1234 5698 7654 32", "the otp is 482913"] {
            XCTAssertTrue(PrivateDetails.found(in: text), text)
        }
        for text in ["3 hours x 1,500 on 2026-12-31", "Total is ₱1,250,000.00", "Invoice 2026-0042 is due 31.12.2026",
                     "What should my password policy for the shop wifi say?", "20 items at 199.99 and 15 at 12",
                     "Pin the note to the invoice"] {
            XCTAssertFalse(PrivateDetails.found(in: text), text)
        }
    }

    func testAQuestionKeepsTheEndOfTheChatWithoutPrivateDetails() throws {
        var chat = (0..<14).map { ChatQuestion.Turn.person("Message \($0)") }
        chat[12] = .person("my otp is 482913")
        chat[11] = .aries("Three ideas.", card: .terms([.init(title: "Deposit first", text: "We start after a deposit.")]))
        chat[13] = .person("Make it\u{7}shorter")
        let question = try ChatQuestion(chat, currency: "PHP", today: "2026-12-25", canDesign: true)
        XCTAssertEqual(question.messages.count, 12)
        XCTAssertEqual(question.messages.first?.text, "Message 1")
        XCTAssertEqual(question.messages.last?.text, "Make it shorter")
        XCTAssertEqual(question.messages[10].text, "Three ideas.\nDeposit first: We start after a deposit.")
        XCTAssertEqual(question.can, [.design, .reminders])

        let long = (0..<11).map { _ in ChatQuestion.Turn.aries(String(repeating: "é", count: 2000)) } + [.person("And now?")]
        let short = try ChatQuestion(long, currency: "PHP", canDesign: false)
        XCTAssertLessThan(try AccountService.json(short).count, RequestLimit.standard)
        XCTAssertEqual(short.messages.last?.text, "And now?")
        XCTAssertEqual(short.can, [.reminders])
    }

    func testAPrivateNewMessageNeverBecomesAQuestion() {
        for (text, words) in [("Call me on +63 917 555 0123", PrivateDetails.warning), ("  ", "Write a message first."),
                              (String(repeating: "a", count: 1001), String(localized: "Use at most \(1000) characters."))] {
            XCTAssertThrowsError(try ChatQuestion([.person(text)], currency: "PHP", canDesign: false)) {
                XCTAssertEqual($0 as? APIError, .validation(words))
            }
        }
        XCTAssertThrowsError(try ChatQuestion([.person("Hi"), .aries("Hello")], currency: "PHP", canDesign: false))
    }

    func testEachKnownCardIsRead() throws {
        XCTAssertEqual(try answer(card: #"{"kind":"draft","client":"","description":"Logo design","quantity":"3","unit":"hr","unit_price":"1500"}"#).card,
                       .draft(.init(client: "", description: "Logo design", quantity: "3", unit: "hr", unit_price: "1500")))
        XCTAssertEqual(try answer(card: #"{"kind":"terms","options":[{"title":"Deposit first","text":"We start after a deposit."}]}"#).card,
                       .terms([.init(title: "Deposit first", text: "We start after a deposit.")]))
        XCTAssertEqual(try answer(card: #"{"kind":"design","description":"Sage green leaves"}"#).card, .design("Sage green leaves"))
        XCTAssertEqual(try answer(card: #"{"kind":"reminders","steps":[{"when":"before","days":3},{"when":"on","days":0}]}"#).card,
                       .reminders([.init(when: .before, days: 3), .init(when: .on, days: 0)]))
        XCTAssertEqual(try answer(card: #"{"kind":"page","page":"clients","since":"a newer field"}"#).card, .page(.clients))
    }

    func testAnUnknownOrBrokenCardLeavesTheWords() throws {
        for card in ["null", #"{"kind":"chart","points":[1]}"#, "[]", #"{"kind":"page","page":"bank"}"#,
                     #"{"kind":"draft","client":"","description":"Logo","quantity":"-3","unit":"","unit_price":"1500"}"#,
                     #"{"kind":"draft","client":"","description":"Logo","quantity":"1","unit":"","unit_price":"1500\n"}"#,
                     #"{"kind":"terms","options":[]}"#, #"{"kind":"design","description":"   "}"#,
                     #"{"kind":"reminders","steps":[{"when":"on","days":3}]}"#] {
            let read = try answer(card: card)
            XCTAssertNil(read.card, card)
            XCTAssertEqual(read.text, "Here it is.")
        }
        for broken in [#"{"source":"model","text":" ","card":null,"nothing_done":false}"#,
                       #"{"source":"rules","text":"Hi","card":null,"nothing_done":false}"#,
                       #"{"source":"model","text":"Hi","card":null}"#] {
            XCTAssertThrowsError(try JSONDecoder().decode(ChatAnswer.self, from: Data(broken.utf8)), broken)
        }
    }

    func testAskingWaitsForTheProviderAndWritingTermsKeepsOnlySoundTexts() async throws {
        let reply = #"{"source":"model","text":"Hello.","card":null,"nothing_done":true}"#
        let question = try ChatQuestion([.person("Hi")], currency: "PHP", today: "2026-12-25", canDesign: false)
        let said = try await ServiceStub.service { _ in .init(body: reply) }.askAries(question, grant: grant)
        XCTAssertTrue(said.nothing_done)
        let request = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(request.request.url?.path, "/api/v1/assistant/chat")
        XCTAssertEqual(request.request.timeoutInterval, 30)
        XCTAssertEqual(request.json?.keys.sorted(), ["can", "currency", "messages", "today"])

        let terms = #"{"source":"model","options":[{"title":"","text":"No title"},{"title":"Pay on time","text":"Please pay by the due date."}]}"#
        let texts = try await ServiceStub.service { _ in .init(body: terms) }
            .writeTerms(TermsBrief(business: .creative, country: "PH", subjects: [.late_payment]), grant: grant)
        XCTAssertEqual(texts, [.init(title: "Pay on time", text: "Please pay by the due date.")])
        XCTAssertEqual(ServiceStub.requests.last?.json?["subjects"] as? [String], ["late_payment"])

        try await ServiceStub.service { _ in .init(body: #"{"saved":true}"#) }
            .report(AnswerReport(.chat, answer: "Hello.", reason: .wrong), grant: grant)
        XCTAssertEqual(ServiceStub.requests.last?.json?.keys.sorted(), ["answer", "feature", "note", "reason"])
    }

    func testAFailureSaysWhatHappened() {
        XCTAssertEqual(APIError.assistantWords(APIError.server(429)), "The AI service has reached its limit. Try again later.")
        XCTAssertEqual(APIError.assistantWords(APIError.server(503, "Aries is resting.")), "Aries AI is unavailable right now.")
        XCTAssertEqual(APIError.assistantWords(APIError.server(422, PrivateDetails.warning)), PrivateDetails.warning)
        XCTAssertEqual(APIError.assistantWords(CancellationError()), "Aries AI is unavailable right now.")
    }

    func testWhatIsMissingFromTheCapabilitiesIsOff() async throws {
        let report = #"{"verified_identity":true,"premium_designs":true,"ai_assistant":"yes","follow_ups_configured":true,"ships_to_the_moon":true}"#
        let can = try await ServiceStub.service { _ in .init(body: report) }.capabilities(grant)
        XCTAssertTrue(can.premiumDesigns && can.followUps)
        XCTAssertFalse(can.aiAssistant || can.mailboxes || can.issuance || can.emailLive || can.paymentsLive)

        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        struct Settings: Decodable { let capabilities: Capabilities }
        let settings = try decoder.decode(Settings.self, from: Data(#"{"capabilities":{"invoice_email_configured":true}}"#.utf8))
        XCTAssertTrue(settings.capabilities.invoiceEmail)

        do {
            _ = try await ServiceStub.service { _ in .init(body: #"{"verified_identity":false,"premium_designs":false}"#) }.capabilities(grant)
            XCTFail("Nobody is signed in")
        } catch { XCTAssertEqual(error as? APIError, .decoding) }
    }
}

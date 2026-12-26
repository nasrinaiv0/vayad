import XCTest
@testable import Vayad

/// The chat with Aries, without a network and without Apple's model: some Macs have that model and some do not.
@MainActor final class ChatStoreTests: XCTestCase {
    private let person = UUID()
    private let folder = FileManager.default.temporaryDirectory.appending(path: "vayad-chats-" + UUID().uuidString)
    private let suite = "vayad-chat." + UUID().uuidString
    private var choice: AiConsent?
    private func consent() -> AiConsent {
        if let choice { return choice }
        let new = AiConsent(defaults: UserDefaults(suiteName: suite) ?? .standard)
        choice = new
        return new
    }

    override func tearDown() async throws {
        UserDefaults().removePersistentDomain(forName: suite)
        try? FileManager.default.removeItem(at: folder)
    }

    /// What was sent to the service.
    private final class Asked: @unchecked Sendable {
        private let lock = NSLock()
        private var all: [ChatQuestion] = []
        var questions: [ChatQuestion] { lock.withLock { all } }
        func add(_ question: ChatQuestion) { lock.withLock { all.append(question) } }
    }
    private let asked = Asked()

    private func store() -> ChatStore { ChatStore(reader: nil, consent: consent()) }
    private func answer(_ json: String) throws -> ChatAnswer { try JSONDecoder().decode(ChatAnswer.self, from: Data(json.utf8)) }
    private func reach(_ reply: @escaping @Sendable () async throws -> ChatAnswer) -> ChatReach {
        ChatReach(person: person, currency: "PHP", ask: { [asked] question in
            asked.add(question)
            return try await reply()
        })
    }
    private func talking(_ words: String = "Start with your costs.", nothingDone: Bool = false) throws -> ChatReach {
        let found = try answer(#"{"source":"model","text":"\#(words)","card":null,"nothing_done":\#(nothingDone)}"#)
        return reach { found }
    }
    private func settled(_ chats: ChatStore) async throws {
        for _ in 0..<200 where chats.work != nil { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertNil(chats.work)
    }
    private func last(_ chats: ChatStore) -> ChatMessage.Content? { chats.current.messages.last?.content }
    private func answer(_ chats: ChatStore) -> ChatMessage.Answer? { if case .answer(let answer) = last(chats) { answer } else { nil } }

    // MARK: The list

    func testOnlyTextStartsAChatAndLinesAreKept() {
        let chats = store()
        chats.send(" \n ")
        XCTAssertTrue(chats.history.isEmpty)
        chats.send("Create an invoice\nfor Dirk")
        XCTAssertEqual(chats.current.messages.map(\.isPerson), [true, false])
        XCTAssertEqual(chats.current.messages[0].text, "Create an invoice\nfor Dirk")
        XCTAssertEqual(chats.current.title, "Create an invoice for Dirk")
        XCTAssertEqual(Chat().title, "New chat")
        XCTAssertEqual(Chat(mode: .design).title, "New design")
    }

    func testNewChatHistoryRenameAndDelete() {
        let chats = store()
        chats.send("First")
        let first = chats.current.id
        chats.startNew()
        XCTAssertTrue(chats.current.messages.isEmpty)
        chats.send("Second")
        XCTAssertEqual(chats.history.map(\.title), ["Second", "First"])
        chats.rename(first, to: "  Prices for 2027 ")
        XCTAssertEqual(chats.history.map(\.title), ["Second", "Prices for 2027"], "A new name doesn't move a chat")
        chats.rename(first, to: " ")
        XCTAssertEqual(chats.history.map(\.title), ["Second", "First"])
        chats.open(first)
        chats.send("Again")
        XCTAssertEqual(chats.history.map(\.id).first, first)
        XCTAssertEqual(chats.history.count, 2)
        chats.delete(first)
        XCTAssertTrue(chats.current.messages.isEmpty)
        XCTAssertEqual(chats.history.map(\.title), ["Second"])
        chats.deleteAll()
        XCTAssertTrue(chats.history.isEmpty)
    }

    func testChatsStayWithinTheirLimits() {
        let chats = store()
        for index in 0..<(ChatStore.chatLimit + 3) { chats.startNew(); chats.send("Chat \(index)") }
        XCTAssertEqual(chats.history.count, ChatStore.chatLimit)
        for _ in 0..<Chat.messageLimit { chats.send("More") }
        XCTAssertEqual(chats.current.messages.count, Chat.messageLimit)
        chats.startNew()
        chats.send(String(repeating: "word ", count: 400))
        XCTAssertEqual(chats.current.messages[0].text.utf16.count, ChatQuestion.questionLimit)
        XCTAssertLessThanOrEqual(chats.current.title.utf16.count, Chat.titleLimit)
        XCTAssertTrue(chats.current.title.hasSuffix("…"))
    }

    func testSearchAndTimes() {
        let chats = store()
        chats.send("Plan reminders")
        XCTAssertTrue(chats.current.matches("friendly NUDGE"), "It looks in the answers too")
        XCTAssertFalse(chats.current.matches("refund"))
        var chat = Chat()
        let now = Date(timeIntervalSince1970: 1_798_200_000) // Friday 25 December 2026, 12:00 in London
        let london = TimeZone(identifier: "Europe/London")!, english = Locale(identifier: "en_GB")
        func shown(_ hoursAgo: Double) -> String {
            chat.changedAt = now.addingTimeInterval(-hoursAgo * 3600)
            return chat.when(now: now, locale: english, zone: london)
        }
        XCTAssertTrue(shown(1).contains(":"), shown(1))
        XCTAssertEqual(shown(48), "Wednesday")
        XCTAssertEqual(shown(24 * 30), "25 Nov 2026")
    }

    // MARK: The question about AI

    func testNothingIsSentBeforeThePersonAllowsIt() async throws {
        let chats = store(), reach = try talking()
        chats.send("How do I raise my prices", with: reach)
        XCTAssertEqual(chats.current.messages.count, 1)
        XCTAssertTrue(chats.asksAboutAI(reach))
        XCTAssertFalse(chats.isUnanswered(reach))
        XCTAssertTrue(asked.questions.isEmpty)
        chats.allowAI(with: reach)
        XCTAssertEqual(chats.work, .thinking)
        try await settled(chats)
        XCTAssertEqual(asked.questions.count, 1)
        XCTAssertEqual(asked.questions[0].messages, [.person("How do I raise my prices")])
        XCTAssertEqual(answer(chats)?.text, "Start with your costs.")
        XCTAssertEqual(answer(chats)?.source, .model)
        XCTAssertFalse(chats.asksAboutAI(reach))
        XCTAssertFalse(chats.offersAI(reach))
    }

    func testNotNowAnswersHereAndCanBeChanged() async throws {
        let chats = store(), reach = try talking()
        chats.send("Help me with my refund policy", with: reach)
        chats.notNow(with: reach)
        XCTAssertEqual(answer(chats)?.source, .device)
        guard case .terms = answer(chats)?.card else { return XCTFail("Ready-made wording") }
        chats.send("How do I raise my prices", with: reach)
        XCTAssertEqual(chats.current.messages.count, 4, "It isn't asked again")
        XCTAssertTrue(chats.offersAI(reach))
        XCTAssertTrue(asked.questions.isEmpty)
        chats.askAboutAI()
        XCTAssertTrue(chats.asksAboutAI(reach))
        chats.allowAI(with: reach)
        try await settled(chats)
        XCTAssertEqual(asked.questions.count, 1)
        XCTAssertEqual(asked.questions[0].messages.last, .person("How do I raise my prices"))
    }

    func testClearMessagesAreNeverSent() throws {
        consent().change(to: true, for: person)
        let chats = store(), reach = try talking()
        for text in ["Write an invoice", "Plan reminders", "Invoice for Dirk, 3 hours x 1500", "Show my clients", "Design a green template"] {
            chats.send(text, with: reach)
            XCTAssertNil(chats.work, text)
            XCTAssertEqual(answer(chats)?.source, .device, text)
        }
        XCTAssertTrue(asked.questions.isEmpty)
    }

    func testAPrivateDetailStaysHere() throws {
        consent().change(to: true, for: person)
        let chats = store()
        chats.send("My password is hunter22, what now", with: try talking())
        XCTAssertEqual(last(chats), .problem(PrivateDetails.warning, retry: nil))
        XCTAssertTrue(asked.questions.isEmpty)
    }

    func testAnotherAccountIsAskedAgain() throws {
        consent().change(to: true, for: UUID())
        let chats = store(), reach = try talking()
        chats.send("How do I raise my prices", with: reach)
        XCTAssertTrue(chats.asksAboutAI(reach))
        XCTAssertTrue(asked.questions.isEmpty)
    }

    // MARK: Answers

    func testAProblemOffersAnotherTryOrWhatWorksHere() async throws {
        consent().change(to: true, for: person)
        let chats = store(), down = reach { throw APIError.server(503) }
        chats.send("How do I raise my prices", with: down)
        try await settled(chats)
        XCTAssertEqual(last(chats), .problem("Aries AI is unavailable right now.", retry: .ask))
        chats.askAgain(with: try talking())
        try await settled(chats)
        XCTAssertEqual(answer(chats)?.source, .model)
        XCTAssertEqual(asked.questions.last?.messages, [.person("How do I raise my prices")], "A problem isn't part of the talk")
        chats.send("Help me with my refund policy", with: down)
        try await settled(chats)
        XCTAssertEqual(answer(chats)?.source, .device)
        XCTAssertEqual(answer(chats)?.note, "Aries AI is unavailable right now. This comes from your device.")
    }

    func testStopEndsTheRequestAndAnAnswerThatComesLateIsDropped() async throws {
        consent().change(to: true, for: person)
        let late = try answer(#"{"source":"model","text":"Late","card":null,"nothing_done":false}"#)
        let chats = store(), slow = reach { try? await Task.sleep(for: .milliseconds(60)); return late }
        chats.send("How do I raise my prices", with: slow)
        XCTAssertEqual(chats.work, .thinking)
        chats.stop()
        XCTAssertNil(chats.work)
        XCTAssertEqual(last(chats), .problem("Stopped.", retry: .ask))
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(chats.current.messages.count, 2)
        chats.startNew()
        chats.send("How do I find clients", with: slow)
        chats.delete(chats.current.id)
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertEqual(chats.history.count, 1, "A deleted chat doesn't come back")
    }

    func testCardsComeFromTheAnswer() async throws {
        consent().change(to: true, for: person)
        let chats = store()
        let draft = try answer("""
            {"source":"model","text":"Here it is.","nothing_done":true,"card":{"kind":"draft","client":"Dirk","description":"Web design","quantity":"3","unit":"hours","unit_price":"1500"}}
            """)
        chats.send("I did some work for Dirk, can you write it up?", with: reach { draft })
        try await settled(chats)
        XCTAssertEqual(answer(chats)?.nothingDone, true)
        guard case .invoice(let idea) = answer(chats)?.card else { return XCTFail("No invoice") }
        XCTAssertEqual([idea.client, idea.currency, idea.items[0].price], ["Dirk", "PHP", "1500"])
        XCTAssertEqual(idea.checks, [])
        XCTAssertEqual(idea.lines(usual: "USD")?.currency, "PHP")
        XCTAssertEqual(InvoiceIdea(.init(client: "", description: "Logo", quantity: "1", unit: "", unit_price: "0"), currency: "PHP").checks,
                       [.client, .price("Logo")], "Nobody named a price, so the form asks for it")
    }

    func testAnAmountFromAriesAIKeepsTheCurrencyThatWasNamed() async throws {
        consent().change(to: true, for: person)
        let draft = try answer("""
            {"source":"model","text":"Here it is.","nothing_done":true,"card":{"kind":"draft","client":"Dirk","description":"Logo","quantity":"1","unit":"","unit_price":"900"}}
            """)
        for (words, currency, asks) in [("I made a logo for Dirk and we agreed on €900, can you write it up?", "EUR", false),
                                        ("I made a logo for Dirk and we agreed on $900, can you write it up?", "PHP", true)] {
            let chats = store()
            chats.send(words, with: reach { draft })
            try await settled(chats)
            guard case .invoice(let idea) = answer(chats)?.card else { return XCTFail("No invoice") }
            XCTAssertEqual(idea.currency, currency, words)
            XCTAssertEqual(idea.checks, asks ? [.currency] : [], words)
        }
    }

    func testTheMenuTurnsAIOnAndOffWithoutSendingAnything() async throws {
        let chats = store(), reach = try talking()
        chats.send("Plan reminders", with: reach)
        chats.allowAI(with: reach)
        XCTAssertTrue(chats.allowsAI(reach))
        XCTAssertNil(chats.work, "An answered chat isn't sent")
        chats.refuseAI(reach)
        XCTAssertFalse(chats.allowsAI(reach))
        chats.send("How do I raise my prices", with: reach)
        XCTAssertEqual(answer(chats)?.source, .device)
        XCTAssertTrue(chats.offersAI(reach))
        XCTAssertTrue(asked.questions.isEmpty)
    }

    func testAnUnsentMessageStaysWithItsChat() {
        let chats = store()
        chats.send("First")
        let first = chats.current.id
        chats.unsent[first] = "And then"
        chats.startNew()
        XCTAssertNil(chats.unsent[chats.current.id])
        chats.open(first)
        XCTAssertEqual(chats.unsent[chats.current.id], "And then")
        chats.delete(first)
        XCTAssertTrue(chats.unsent.isEmpty)
    }

    func testAnswersAreReadInParts() {
        XCTAssertEqual(AnswerBlock.read("Two ideas:\n- Raise it\n • Bundle it \n\nWhich one?"),
                       [.text("Two ideas:"), .list(["Raise it", "Bundle it"]), .text("Which one?")])
        XCTAssertEqual(AnswerBlock.read("-5 is not a list\n- \nEnd"), [.text("-5 is not a list\n- \nEnd")])
        XCTAssertEqual(AnswerBlock.read("\n\n"), [])
    }

    func testTheServiceAddsUpAndNamesStayOnTheDevice() async throws {
        let grant = AccountService.Grant(access_token: "t", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: nil, factors: nil))
        let service = ServiceStub.service { seen in
            seen.request.url?.path == "/rest/v1/workspace_clients" ? .init(body: #"[{"name":"Dirk"}]"#) : .init(body: """
                {"currency":"PHP","kind":"provisional","subtotal":"4500.00","discount_total":"0.00","taxable_total":"4500.00","tax_total":"0.00","total":"4500.00",
                 "lines":[{"gross":"4500.00","discount":"0.00","net":"4500.00","tax":"0.00","total":"4500.00"}]}
                """)
        }
        let names = try await service.clientNames(grant: grant)
        XCTAssertEqual(names, ["Dirk"])
        let idea = InvoiceIdea(.init(client: "Dirk", description: "Web design", quantity: "3", unit: "hours", unit_price: "1500"), currency: "PHP")
        let amount = try await service.subtotal(of: idea, usual: "USD", grant: grant)
        XCTAssertEqual(amount, Money.format(string: "4500.00", currency: "PHP"))
        let open = InvoiceIdea(.init(client: "Dirk", description: "Web design", quantity: "3", unit: "hours", unit_price: "0"), currency: "PHP")
        let none = try await service.subtotal(of: open, usual: "USD", grant: grant)
        XCTAssertNil(none, "Nobody named a price, so nothing is added up")
    }

    // MARK: Designs

    func testEveryDesignHasItsOwnBackground() async throws {
        let webp = "data:image/webp;base64," + Data("RIFF0000WEBPVP8 ".utf8).base64EncodedString()
        let chats = store(), pictures = chats.pictures, message = UUID()
        let first = DesignPictures.Place(message: message, index: 0), second = DesignPictures.Place(message: message, index: 1)
        await pictures.paint(first) { PaintedBackground(image: webp, remaining: 9) }
        XCTAssertEqual(pictures.picture(first)?.address, webp)
        XCTAssertNil(pictures.picture(second))
        XCTAssertEqual(pictures.remaining, 9)
        await pictures.paint(second) { throw APIError.server(429, "You have used all 10 AI backgrounds for this month. You get more on the 1st.") }
        XCTAssertEqual(pictures.picture(second), .failed("You have used all 10 AI backgrounds for this month. You get more on the 1st."))
        await pictures.paint(second) { throw APIError.server(0) }
        XCTAssertEqual(pictures.picture(second), .failed("The background could not be made. Try again."))
        pictures.erase(first)
        XCTAssertNil(pictures.picture(first))
        await pictures.paint(first) {
            // The person cleared this device while the picture was on its way.
            await chats.deleteAll()
            return PaintedBackground(image: webp, remaining: 8)
        }
        XCTAssertNil(pictures.picture(first))
    }

    func testABackgroundKnowsOnlyTheLookAndTheColors() async throws {
        let design = try XCTUnwrap(PremiumCollection.bundled().first), webp = "data:image/webp;base64," + Data("RIFF0000WEBPVP8 ".utf8).base64EncodedString()
        let service = ServiceStub.service { _ in .init(body: #"{"image":"\#(webp)","remaining":4}"#) }
        let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: person, email: nil, factors: nil))
        let made = try await service.paintBackground(BackgroundWish("soft waves", on: design, for: nil), grant: grant)
        XCTAssertEqual(made, PaintedBackground(image: webp, remaining: 4))
        let sent = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(sent.request.url?.path, "/api/v1/designs/background")
        XCTAssertEqual(sent.json?.keys.sorted(), ["category", "description", "palette"])
        XCTAssertEqual((sent.json?["palette"] as? [String: String])?["primary"], design.palette.primary)
        let wrong = ServiceStub.service { _ in .init(body: #"{"image":"https://example.com/a.webp","remaining":null}"#) }
        do {
            _ = try await wrong.paintBackground(BackgroundWish("soft waves", on: design, for: nil), grant: grant)
            XCTFail("Only a prepared picture goes behind an invoice")
        } catch {}
    }

    func testNoLookLeavesTheDeviceBeforeThePersonAllowsIt() async throws {
        consent().change(to: true, for: person)
        let looks = Asked()
        var reach = try talking()
        reach.draw = { look in
            looks.add(try ChatQuestion([.person(look)], currency: "PHP", canDesign: false))
            throw APIError.offline
        }
        let chats = store()
        chats.startNew(.design)
        chats.send("Sage green leaves", with: reach)
        XCTAssertTrue(chats.asksAboutDesigns, "The yes to AI answers doesn't cover it")
        XCTAssertNil(chats.work)
        chats.keepDesignsHere()
        XCTAssertFalse(chats.asksAboutDesigns)
        XCTAssertEqual(answer(chats)?.card, .page(.templates))

        chats.send("Sage green leaves with gold", with: reach)
        XCTAssertTrue(chats.asksAboutDesigns)
        XCTAssertTrue(looks.questions.isEmpty)
        chats.allowDesigns(with: reach)
        try await settled(chats)
        XCTAssertEqual(looks.questions.count, 1)
        chats.send("Darker", with: reach)
        XCTAssertFalse(chats.asksAboutDesigns, "It is asked once")
        try await settled(chats)

        // Turned off in Settings. The button of a design asks again, and goes on by itself after a yes.
        consent().change(to: false, for: person, .designs)
        XCTAssertTrue(chats.allowsAI(reach), "The two choices are separate")
        var painted = 0
        chats.whenDesignsAllowed(reach) { _ in painted += 1 }
        XCTAssertEqual(painted, 0)
        XCTAssertTrue(chats.asksAboutDesigns)
        chats.allowDesigns(with: reach)
        XCTAssertEqual(painted, 1)
        chats.whenDesignsAllowed(reach) { _ in painted += 1 }
        XCTAssertEqual(painted, 2)
    }

    func testTheQuestionAboutDesignsStaysInItsChat() async throws {
        var reach = try talking()
        reach.draw = { _ in throw APIError.offline }
        let chats = store()
        chats.send("Design a sage green template", with: reach)
        chats.design("sage green template", with: reach)
        XCTAssertTrue(chats.asksAboutDesigns)
        chats.startNew()
        XCTAssertFalse(chats.asksAboutDesigns)
        chats.open(try XCTUnwrap(chats.history.first?.id))
        XCTAssertTrue(chats.asksAboutDesigns)
        chats.send("Show my clients", with: reach)
        XCTAssertFalse(chats.asksAboutDesigns, "The person went on with something else")
    }

    func testADesignChatSendsOnlyTheLook() async throws {
        consent().change(to: true, for: person, .designs)
        let drawn = DesignSet(source: .openrouter, designs: Array(try PremiumCollection.bundled().prefix(3)), note: "Made from your description")
        let looks = Asked()
        var reach = try talking()
        reach.draw = { look in
            looks.add(try ChatQuestion([.person(look)], currency: "PHP", canDesign: false))
            return drawn
        }
        let chats = store()
        chats.send("Design a sage green template", with: reach)
        XCTAssertEqual(answer(chats)?.card, .design("sage green template"))
        chats.design("sage green template", with: reach)
        XCTAssertEqual(chats.work, .designing)
        try await settled(chats)
        XCTAssertEqual(chats.current.mode, .design)
        guard case .designs(let designs) = last(chats) else { return XCTFail("No designs") }
        XCTAssertEqual(designs.shown, drawn.designs[0])
        chats.choose(2, in: chats.current.messages.last!.id)
        chats.choose(7, in: chats.current.messages.last!.id)
        guard case .designs(let chosen) = last(chats) else { return XCTFail("No designs") }
        XCTAssertEqual(chosen.shown, drawn.designs[2])
        chats.send("make it darker", with: reach)
        try await settled(chats)
        XCTAssertEqual(looks.questions.last?.messages.first?.text, "sage green template. make it darker")
        chats.send("Write to dirk@example.com", with: reach)
        guard case .problem(_, retry: nil) = last(chats) else { return XCTFail("An address is not a look") }
        chats.send("Invoice for Dirk, 3 hours x 1500", with: reach)
        guard case .invoice = answer(chats)?.card else { return XCTFail("A price means an invoice, also here") }
        XCTAssertTrue(asked.questions.isEmpty)
        chats.begin("How do I raise my prices", with: reach)
        XCTAssertEqual(chats.current.mode, .general, "A message from a page never goes to the design service")
    }

    func testADesignThatFailsCanBeTriedAgain() async throws {
        consent().change(to: true, for: person, .designs)
        var reach = try talking()
        reach.draw = { _ in throw APIError.server(422, "Vayad only designs invoices.") }
        let chats = store()
        chats.startNew(.design)
        chats.send("ok", with: reach)
        XCTAssertNil(answer(chats)?.card)
        chats.send("A picture of my dog", with: reach)
        try await settled(chats)
        XCTAssertEqual(last(chats), .problem("Vayad only designs invoices.", retry: .design("A picture of my dog")))
        XCTAssertEqual(chats.current.look, "")
    }

    func testTheRequestForDesignsHoldsNoNames() throws {
        var business = BusinessProfile(use: .business)
        business.name = "NasrinAI Software Development"
        business.brandColours = ["#0A3D62", "#F6C445"]
        let sent = try JSONValue(DesignWish("Sage green", for: business))
        XCTAssertEqual(sent.object?.keys.sorted(), ["category", "count", "description", "palette_hint", "style", "use", "use_ai"])
        XCTAssertFalse(String(decoding: try AccountService.json(DesignWish("Sage green", for: business)), as: UTF8.self).contains("NasrinAI"))
    }

    // MARK: Keeping

    private func full() async throws -> ChatStore {
        consent().change(to: true, for: person)
        let chats = store(), reach = try talking("Two ideas:\\n- Raise it\\n- Bundle it", nothingDone: true)
        chats.keep(for: person, on: ChatDisk(folder: folder))
        for text in ["Invoice for Dirk, 3 hours x 1500", "Create an invoice", "Plan reminders", "Show my clients"] { chats.send(text) }
        chats.send("How do I raise my prices", with: reach)
        try await settled(chats)
        chats.send("Help me with my refund policy")
        chats.send("Design a green template", with: ChatReach(person: person, draw: { _ in throw APIError.offline }))
        chats.rename(chats.current.id, to: "Dirk")
        return chats
    }

    func testChatsStayOnTheDeviceUntilTheyAreDeleted() async throws {
        let disk = ChatDisk(folder: folder), first = try await full()
        let again = store()
        again.keep(for: person, on: disk)
        XCTAssertEqual(again.history.map(\.id), first.history.map(\.id))
        XCTAssertEqual(again.history[0].messages, first.history[0].messages, "Every kind of card comes back as it was")
        XCTAssertEqual(again.history[0].name, "Dirk")
        XCTAssertTrue(again.current.messages.isEmpty, "The app opens with a new chat")
        again.delete(again.history[0].id)
        XCTAssertTrue(try disk.read(person).isEmpty)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: folder.path), [], "Nothing is left behind")
    }

    func testChatsLeaveWithTheirOwner() async throws {
        let disk = ChatDisk(folder: folder), chats = try await full()
        chats.end()
        XCTAssertTrue(try disk.read(person).isEmpty)
        chats.send("Hello")
        XCTAssertTrue(try disk.read(person).isEmpty, "Nothing is written after signing out")
        _ = try await full()
        let next = store()
        next.keep(for: UUID(), on: disk)
        XCTAssertTrue(next.history.isEmpty)
        XCTAssertTrue(try disk.read(person).isEmpty, "Another person's sign-in removes what was left")
    }

    func testAMessageWrittenBeforeTheFileOpenedIsKeptToo() async throws {
        _ = try await full()
        let chats = store()
        chats.send("Plan reminders")
        chats.keep(for: person, on: ChatDisk(folder: folder))
        XCTAssertEqual(chats.history.map(\.title), ["Plan reminders", "Dirk"])
        XCTAssertEqual(try ChatDisk(folder: folder).read(person).count, 2)
    }

    func testAnythingUnexpectedInTheFileIsLeftOut() throws {
        let disk = ChatDisk(folder: folder), id = UUID().uuidString
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        func write(_ json: String) throws { try Data(json.utf8).write(to: folder.appending(path: person.uuidString.lowercased() + ".json")) }
        try write("no chats")
        XCTAssertTrue(try disk.read(person).isEmpty)
        try write("""
            [{"id":"\(id)","mode":"general","look":"","changedAt":0,"messages":[
              {"id":"\(id)","content":{"person":{"_0":"Hello"}}}, {"id":"x"}, 5,
              {"id":"\(id)","content":{"answer":{"_0":{"text":"Pay me","source":"model","nothingDone":false,"card":{"kind":"transfer"}}}}}]},
             {"id":"\(id)","mode":"other"}, null]
            """)
        let kept = try disk.read(person)
        XCTAssertEqual(kept.count, 1)
        XCTAssertEqual(kept[0].messages.map(\.text), ["Hello", "Pay me"])
        XCTAssertNil(kept[0].messages[1].card)
    }

    func testAnUnansweredMessageCanBeAnsweredLater() async throws {
        consent().change(to: true, for: person)
        let never = reach { try await Task.sleep(for: .seconds(60)); throw APIError.offline }
        let chats = store()
        chats.keep(for: person, on: ChatDisk(folder: folder))
        chats.send("How do I raise my prices", with: never)
        // The app closed while Aries was thinking.
        let later = store(), reach = try talking()
        later.keep(for: person, on: ChatDisk(folder: folder))
        later.open(later.history[0].id)
        XCTAssertTrue(later.isUnanswered(reach))
        later.askAgain(with: reach)
        try await settled(later)
        XCTAssertEqual(answer(later)?.source, .model)
    }
}

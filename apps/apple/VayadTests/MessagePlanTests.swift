import XCTest
@testable import Vayad

/// Reminders that a person sends themselves: the text, the link, the plan, and what the app never claims.
@MainActor final class MessagePlanTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600),
                                             user: .init(id: UUID(), email: nil, factors: nil), refresh_token: "test")
    private let sender = MessageSender(name: "NasrinAI Software Development", payments: [PaymentMethod(name: "Wallet", details: "0900 000 0001")])

    // MARK: The shared cases

    private struct Cases: Decodable {
        struct Reminder: Decodable {
            struct Facts: Decodable { let words, business, label, currency, balance, dueDate: String, payments: [PaymentMethod] }
            let why: String, reminder: Facts, text: String, short: String
        }
        struct Message: Decodable { let text, short, subject: String }
        struct Way: Decodable {
            struct Reach: Decodable { let email, phone, messenger, instagram, telegram: String }
            struct Answer: Decodable {
                struct Opening: Decodable { let href, text: String, paste, pick: Bool }
                let opening: Opening?, missing: String?, unavailable: String?
            }
            let channel: AutomationRule.Channel, device: String, reach: Reach, way: Answer
        }
        let reminders: [Reminder], message: Message, ways: [Way]
    }

    private func cases() throws -> Cases {
        let url = try XCTUnwrap(Bundle(for: MessagePlanTests.self).url(forResource: "message-cases", withExtension: "json"))
        return try JSONDecoder().decode(Cases.self, from: Data(contentsOf: url))
    }

    func testAClientReadsTheSameAsFromTheWebApp() throws {
        let cases = try cases()
        XCTAssertFalse(cases.reminders.isEmpty)
        for item in cases.reminders {
            let facts = item.reminder
            let text = ReminderText(words: facts.words, business: facts.business, label: facts.label, currency: facts.currency,
                                    balance: facts.balance, dueDate: facts.dueDate, payments: facts.payments)
            XCTAssertEqual(text.full, item.text, item.why)
            XCTAssertEqual(text.short(), item.short, item.why)
            XCTAssertLessThanOrEqual(text.short().utf16.count, ReminderText.viberLimit, item.why)
        }
    }

    func testEveryAppOpensLikeInTheWebApp() throws {
        let cases = try cases()
        XCTAssertGreaterThan(cases.ways.count, 20)
        for item in cases.ways {
            var client = ClientCard(name: "Dirk", email: item.reach.email)
            (client.phone, client.messenger) = (item.reach.phone, item.reach.messenger)
            (client.instagram, client.telegram) = (item.reach.instagram, item.reach.telegram)
            let device = try XCTUnwrap(SendWay.Device(rawValue: item.device)), why = "\(item.channel) on \(item.device)"
            let way = SendWay(item.channel, to: client, text: cases.message.text, short: cases.message.short, subject: cases.message.subject, on: device)
            switch way {
            case .open(let opening):
                let wanted = try XCTUnwrap(item.way.opening, why)
                XCTAssertEqual(opening.link.absoluteString, wanted.href, why)
                XCTAssertEqual(opening.text, wanted.text, why)
                XCTAssertEqual(opening.paste, wanted.paste, why)
                XCTAssertEqual(opening.pick, wanted.pick, why)
            case .missing(let missing): XCTAssertEqual(missing.rawValue, item.way.missing, why)
            case .phoneOnly: XCTAssertEqual(item.way.unavailable, "phone-only", why)
            }
        }
    }

    // MARK: The plan

    private func draft(due: String = "2027-01-14", today: String = "2026-12-26") -> ReminderDraft {
        ReminderDraft(estimate: UUID(), due: due, client: "Dirk", app: .whatsapp, today: today)
    }

    func testReadyMadePlansCountFromTheDueDate() {
        var plan = draft()
        XCTAssertEqual(plan.lines.map(\.day), ["2027-01-11", "2027-01-14", "2027-01-21", "2027-02-13"])
        XCTAssertTrue(plan.lines.allSatisfy { $0.app == .whatsapp && $0.words.hasPrefix("Hi Dirk,") })
        plan.use(.gentle, in: .viber, today: "2026-12-26")
        XCTAssertEqual(plan.lines.map(\.day), ["2027-01-14", "2027-01-21", "2027-02-13"])
        XCTAssertTrue(plan.lines.allSatisfy { $0.app == .viber })
        plan.use(.firm, in: .sms, today: "2026-12-26")
        XCTAssertEqual(plan.lines.count, 6)
        XCTAssertNil(plan.problem(today: "2026-12-26"))
    }

    func testAnOverdueEstimateStartsToday() {
        let late = draft(due: "2026-12-01")
        XCTAssertEqual(late.lines.map(\.day), ["2026-12-26", "2027-01-02", "2027-01-25"])
        XCTAssertTrue(late.lines[0].words.contains("following up"))
        // Due tomorrow: three days before is over.
        XCTAssertEqual(draft(due: "2026-12-27").lines.first?.day, "2026-12-27")
    }

    func testChecksThePlanBeforeItStarts() {
        let today = "2026-12-26"
        var plan = draft()
        plan.lines[1].day = plan.lines[0].day
        XCTAssertEqual(plan.problem(today: today), .sameDay)
        plan = draft()
        plan.lines[0].words = " \n"
        XCTAssertEqual(plan.problem(today: today), .empty)
        plan.lines[0].day = "2026-12-25"
        XCTAssertEqual(plan.problem(today: today), .past)
        plan.lines = []
        XCTAssertEqual(plan.problem(today: today), .nothing)
        plan.add(today: today)
        XCTAssertEqual(plan.lines.map(\.day), [today])
        plan.lines[0].day = "2028-12-26"
        XCTAssertEqual(plan.problem(today: today), .far)
        plan.lines[0].day = today
        for _ in 0..<20 { plan.add(today: today) }
        XCTAssertEqual(plan.lines.count, ReminderDraft.most)
        XCTAssertNil(plan.problem(today: today))
    }

    func testAClientGetsThreeMessagesAWeekAtMost() {
        let today = "2026-12-26"
        var plan = draft()
        for (days, wanted) in [(["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-07"], ReminderDraft.Problem.sameWeek),
                               (["2027-01-07", "2027-01-01", "2027-01-03", "2027-01-05"], .sameWeek),
                               (["2027-01-01", "2027-01-02", "2027-01-03", "2027-01-08"], nil), (["2027-01-01", "2027-01-02", "2027-01-03"], nil)] {
            plan.lines = days.map { .init(day: $0, app: .sms, words: "Hello") }
            XCTAssertEqual(plan.problem(today: today), wanted, days.joined(separator: " "))
        }
        XCTAssertEqual(ReminderDraft.Problem.sameWeek.words, "Send three messages a week at most.")
    }

    func testAskingTwiceIsTheSamePlanAndAChangeIsAnother() throws {
        var plan = draft()
        let first = plan.id
        XCTAssertEqual(plan.plan().id, first)
        plan.lines.swapAt(0, 3)
        plan.lines[0].words = String(repeating: "a", count: 600) + "\u{7}"
        XCTAssertNotEqual(plan.id, first)
        let sent = plan.plan(zone: try XCTUnwrap(TimeZone(identifier: "Asia/Manila")))
        XCTAssertEqual(sent.steps.map(\.send_on), sent.steps.map(\.send_on).sorted())
        XCTAssertEqual(sent.steps.last?.words.count, ReminderDraft.longest)
        XCTAssertEqual(sent.time_zone, "Asia/Manila")
        let json = try JSONSerialization.jsonObject(with: AccountService.json(sent)) as? [String: Any]
        XCTAssertEqual(json?.keys.sorted(), ["estimate_id", "id", "steps", "time_zone"])
        XCTAssertEqual((json?["steps"] as? [[String: Any]])?.first?.keys.sorted(), ["channel", "send_on", "words"])
    }

    // MARK: The list

    private func plans() throws -> [MessagePlan] { try JSONDecoder().decode([MessagePlan].self, from: Data(RoutineWorld.messages.utf8)) }

    /// The same rule as the web app's send/ready.ts.
    func testNobodyGetsTwoRemindersOnOneDay() throws {
        let manila = try XCTUnwrap(TimeZone(identifier: "Asia/Manila")), dirk = ClientCard(name: "Dirk"), river = ClientCard(name: "River Lane Studio")
        func plan(_ number: String, _ client: ClientCard?, due: String, ready: Int? = 2, sent: String? = nil) -> MessagePlan {
            MessagePlan(id: UUID(), estimate_id: UUID(), number: number, client: client, currency: "PHP", balance: "100.00", due_date: due, state: .running, ready: ready,
                        steps: [.init(position: 1, send_on: "2027-01-14", channel: .sms, words: "Hello", status: sent == nil ? .skipped : .sent, settled_at: sent),
                                .init(position: 2, send_on: "2027-01-21", channel: .sms, words: "Hello", status: .planned)])
        }
        func numbers(_ plans: [MessagePlan], today: String = "2027-01-21") -> [String?] { MessagePlan.ready(among: plans, today: today, in: manila).map(\.number) }
        let plans = [plan("1", dirk, due: "2027-01-14"), plan("2", dirk, due: "2027-01-10"), plan("3", nil, due: "2027-01-12"), plan("4", nil, due: "2027-01-08")]
        XCTAssertEqual(numbers(plans), ["4", "2", "3"], "The oldest payment first, and one for each client")
        // Late in the evening in London is the next morning in Manila.
        let sent = plan("5", dirk, due: "2027-01-09", ready: nil, sent: "2027-01-20T22:30:00.482913Z")
        XCTAssertEqual(numbers(plans + [sent, plan("6", river, due: "2027-01-15")]), ["4", "3", "6"], "Dirk already got one today")
        XCTAssertEqual(numbers(plans + [sent], today: "2027-01-22"), ["4", "2", "3"])
    }

    func testSaysHowEachPlanIsDoing() throws {
        let plans = try plans()
        XCTAssertEqual(plans.map(\.summary), ["Ready to send", "Next reminder Jan 21 · Viber", "Paused", "Paid. Nothing left to send"])
        XCTAssertEqual(plans[0].name, "Dirk")
        // An invoice without a number and without a saved client still has a name.
        XCTAssertEqual(plans[3].name, "Invoice")
    }

    /// After one reminder the person hears when to look again.
    func testSaysWhenTheNextOneIsReady() throws {
        let plan = try plans()[0], first = try XCTUnwrap(plan.steps.first), last = try XCTUnwrap(plan.steps.last)
        let next = try XCTUnwrap(plan.steps.dropFirst().first)
        XCTAssertEqual(plan.said(after: first), "Marked as sent. The next one is ready on \(Dates.short(next.send_on)).")
        XCTAssertEqual(plan.said(after: last), "Marked as sent")
    }

    func testAMessageHoldsTheAmountOfToday() throws {
        let plan = try plans()[0], step = try XCTUnwrap(plan.readyStep)
        guard case .open(let opening) = plan.way(step, in: .whatsapp, from: sender, on: .iphone) else { return XCTFail("WhatsApp must open") }
        XCTAssertEqual(opening.text, "Hi Dirk,\n\nA friendly reminder about this one.\n\nINV-0104: PHP 10,000.00, due Jan 14, 2027\n\nWallet\n0900 000 0001\n\nNasrinAI Software Development")
        XCTAssertTrue(opening.link.absoluteString.hasPrefix("https://wa.me/639170000001?text=Hi%20Dirk"))
        // "Edit the message" changes the words for this one time. What Vayad adds stays.
        var edited = step
        edited.words = "Hello Dirk"
        guard case .open(let other) = plan.way(edited, in: .whatsapp, from: sender, on: .iphone) else { return XCTFail("WhatsApp must open") }
        XCTAssertEqual(other.text, "Hello Dirk\n\n" + plan.message(from: sender).added(.whatsapp, to: plan.recipient, on: .iphone))
        XCTAssertEqual(plan.way(step, in: .instagram, from: sender, on: .iphone), .missing(.instagram))
        guard case .open(let mail) = plan.way(step, in: .email, from: sender, on: .iphone) else { return XCTFail("Email must open") }
        XCTAssertTrue(mail.link.absoluteString.contains("subject=Invoice%20INV-0104%20from%20NasrinAI%20Software%20Development"), mail.link.absoluteString)
        // Without a saved client the person picks the chat in the other app.
        guard case .open(let picked) = try plans()[3].way(step, in: .whatsapp, from: sender, on: .iphone) else { return XCTFail("The person picks the chat") }
        XCTAssertTrue(picked.pick)
    }

    func testFindsTheRemindersOfAnInvoiceThatWasChangedLater() async throws {
        let service = ServiceStub.service { seen in .init(body: seen.request.url?.path == "/rest/v1/business_profiles" ? "[]" : RoutineWorld.messages) }
        let desk = MessageDesk()
        await desk.load(service, grant)
        let dirk = try XCTUnwrap(UUID(uuidString: "cc000000-0000-4000-8000-000000000002"))
        func invoice(_ id: UUID = UUID(), root: UUID? = nil, number: String? = "INV-0104") -> ClientProfile.Estimate {
            .init(id: id, root_id: root, number: number, due_date: "2027-01-14", currency: "PHP", total: "10000.00", balance: "10000.00", state: .due)
        }
        let first = try XCTUnwrap(desk.plans.first)
        // A plan belongs to the first save. The page shows the newest one, and knows both.
        XCTAssertEqual(desk.plan(for: invoice(root: first.estimate_id), of: dirk)?.id, first.id)
        XCTAssertNil(desk.plan(for: invoice(first.estimate_id, root: UUID()), of: dirk), "Another invoice that looks the same has no reminders")
        // The invoice that was just sent doesn't know its first save.
        XCTAssertEqual(desk.plan(for: invoice(first.estimate_id), of: dirk)?.id, first.id)
        XCTAssertEqual(desk.plan(for: invoice(), of: dirk)?.id, first.id)
        XCTAssertNil(desk.plan(for: invoice(number: nil), of: dirk))
        XCTAssertNil(desk.plan(for: invoice(), of: UUID()))
    }

    private func stocked() async -> (MessageDesk, AccountService) {
        let service = ServiceStub.service { seen in
            switch (seen.request.httpMethod ?? "", seen.request.url?.path ?? "") {
            case ("GET", "/api/v1/personal/messages"): .init(body: RoutineWorld.messages)
            case ("GET", "/rest/v1/business_profiles"): .init(body: "[]")
            default: .init(body: "[]")
            }
        }
        let desk = MessageDesk()
        await desk.load(service, grant)
        return (desk, service)
    }

    /// Someone writes their own words, closes the sheet to look something up, and finds the old text again.
    func testOwnWordsStayWithTheReminderUntilItGoesOut() async throws {
        let (desk, service) = await stocked()
        let plan = try XCTUnwrap(desk.ready.first), usual = try XCTUnwrap(plan.readyStep).words
        XCTAssertEqual(desk.readyStep(of: plan)?.words, usual)
        desk.write("Hi Dirk, these are my own words about the invoice.", for: plan)
        // The sheet closes and opens again: it asks the same desk.
        XCTAssertEqual(desk.readyStep(of: plan)?.words, "Hi Dirk, these are my own words about the invoice.")
        XCTAssertEqual(plan.readyStep?.words, usual, "The plan itself keeps its words")
        desk.write(usual, for: plan)
        XCTAssertEqual(desk.readyStep(of: plan)?.words, usual)
        desk.write("Other words", for: plan)
        let step = try XCTUnwrap(desk.readyStep(of: plan))
        let problem = await desk.settle(step, of: plan, in: step.channel, sent: true, service, grant)
        XCTAssertNil(problem)
        XCTAssertEqual(ServiceStub.requests.last?.json?["sent"] as? Bool, true)
    }

    /// Skip this one and Mark as sent acted with one tap and couldn't be taken back.
    func testASkippedReminderComesBackWithUndo() async throws {
        let (desk, service) = await stocked()
        let plan = try XCTUnwrap(desk.ready.first), step = try XCTUnwrap(plan.readyStep)
        func posts() -> Int { ServiceStub.requests.filter { $0.request.httpMethod == "POST" }.count }
        var problems = [String]()
        let undo = desk.putAway(step, of: plan, in: step.channel, sent: false, service, grant, wait: .milliseconds(300)) { problems.append($0) }
        XCTAssertTrue(desk.ready.isEmpty, "Off the list at once")
        XCTAssertNil(desk.readyStep(of: plan))
        XCTAssertEqual(posts(), 0, "The service hears nothing while Undo is there")
        XCTAssertTrue(undo())
        XCTAssertEqual(desk.ready.map(\.id), [plan.id])
        try await Task.sleep(for: .milliseconds(500))
        XCTAssertEqual(posts(), 0, "Taken back for good")

        let late = desk.putAway(step, of: plan, in: step.channel, sent: false, service, grant, wait: .milliseconds(100)) { problems.append($0) }
        for _ in 0..<40 where posts() == 0 { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(posts(), 1)
        XCTAssertEqual(ServiceStub.requests.last?.json?["sent"] as? Bool, false)
        for _ in 0..<40 where desk.isBusy { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertFalse(late(), "Too late: the service has it")
        XCTAssertEqual(problems, [])
    }

    /// When the service doesn't take it, the reminder is ready again and the person hears why.
    func testAReminderThatCouldNotBePutAwayIsReadyAgain() async throws {
        let (desk, _) = await stocked()
        let plan = try XCTUnwrap(desk.ready.first), step = try XCTUnwrap(plan.readyStep)
        var problems = [String]()
        let down = ServiceStub.service { _ in .init(status: 503, body: "{}") }
        _ = desk.putAway(step, of: plan, in: step.channel, sent: true, down, grant, wait: .milliseconds(50)) { problems.append($0) }
        for _ in 0..<40 where problems.isEmpty { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(problems.count, 1)
        XCTAssertEqual(desk.ready.map(\.id), [plan.id])
    }

    func testCountsAsSentOnlyWhenThePersonSaysSo() async throws {
        let service = ServiceStub.service { seen in
            switch (seen.request.httpMethod ?? "", seen.request.url?.path ?? "") {
            case ("GET", "/api/v1/personal/messages"): .init(body: RoutineWorld.messages)
            case ("GET", "/rest/v1/business_profiles"): .init(body: #"[{"profile":{"use":"business","name":"NasrinAI Software Development"}}]"#)
            case (_, let path) where path.hasSuffix("/remove"): .init(status: 404, body: #"{"detail":"These reminders have finished or were removed"}"#)
            default: .init(body: "[]")
            }
        }
        let desk = MessageDesk()
        await desk.load(service, grant)
        XCTAssertEqual(desk.shape, .ready)
        XCTAssertEqual(desk.sender.name, "NasrinAI Software Development")
        XCTAssertEqual(desk.ready.map(\.label), ["INV-0104"])
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.httpMethod == "POST" })

        let plan = try XCTUnwrap(desk.ready.first), step = try XCTUnwrap(plan.readyStep)
        let again = await desk.check(plan, service, grant)
        XCTAssertEqual(again, .due(plan))
        XCTAssertFalse(desk.isBusy)
        let refused = await desk.change(plan, .remove, service, grant)
        XCTAssertEqual(refused, "These reminders have finished or were removed")
        let problem = await desk.settle(step, of: plan, in: .viber, sent: true, service, grant)
        XCTAssertNil(problem)
        let last = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(last.request.url?.path, "/api/v1/personal/messages/\(plan.id.uuidString.lowercased())/steps/2")
        XCTAssertEqual(last.request.url?.query, "today=\(Dates.today())")
        XCTAssertEqual(last.json?["channel"] as? String, "viber")
        XCTAssertEqual(last.json?["sent"] as? Bool, true)
        XCTAssertTrue(desk.plans.isEmpty)
        let offline = await desk.check(plan, ServiceStub.service { _ in .init(status: 503, body: "{}") }, grant)
        XCTAssertNil(offline, "Nothing goes out unchecked")
    }
}

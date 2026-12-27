import XCTest
@testable import Vayad

/// A person's own reminder plan: the map, what this device keeps of it, and the reminders that really start. The web app
/// has the same rules in features/automation/own.
@MainActor final class OwnPlanTests: XCTestCase {
    private let today = "2027-01-10"
    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))
    private let folder = FileManager.default.temporaryDirectory.appending(path: "own-plan." + UUID().uuidString)
    private var disk: DraftDisk { DraftDisk(folder: folder) }

    override func tearDown() async throws { try? FileManager.default.removeItem(at: folder) }

    private func days(_ plan: PlanDraft) -> [Int] { plan.reminders.map(\.day) }
    private func refusal(_ outcome: PlanDraft.Outcome) -> PlanDraft.Problem? { if case .failure(let problem) = outcome { problem } else { nil } }
    private func done(_ outcome: PlanDraft.Outcome) throws -> PlanDraft { try outcome.get().plan }

    // MARK: The map

    func testAnOwnPlanHoldsRemindersOnly() throws {
        var plan = PlanDraft.own(.gentle)
        XCTAssertEqual(days(plan), [0, 7, 30])
        XCTAssertEqual(plan.reminders.map(\.words), [ReminderWords.due, ReminderWords.late, ReminderWords.last])
        plan = try done(plan.removing(1))
        XCTAssertEqual(days(plan), [0, 30], "No check stays behind on day 7")
        plan = try done(plan.removing(0))
        XCTAssertEqual(refusal(plan.removing(0)), .onlyReminder)
        XCTAssertEqual(plan.rule.policy.max_sends, 1)
    }

    func testAReminderKeepsItsWordsAndGetsItsOwnDay() throws {
        var plan = PlanDraft.own(.standard)
        plan = try done(plan.changing(1, day: 1, app: .viber, words: "Hello again", everywhere: false))
        XCTAssertEqual(days(plan), [-3, 1, 7, 30])
        XCTAssertEqual(plan.reminders[1].words, "Hello again")
        XCTAssertEqual(plan.reminders.map(\.app), [.email, .viber, .email, .email])
        XCTAssertNil(plan.flow)
        plan = try done(plan.moving(1, by: 1))
        XCTAssertEqual(plan.reminders.map(\.words)[2], "Hello again", "The words move with the message")
        XCTAssertEqual(days(plan), [-3, 1, 7, 30], "The days stay")
        plan = try done(plan.copying(2))
        XCTAssertEqual(plan.reminders.filter { $0.words == "Hello again" }.count, 2)
        XCTAssertEqual(refusal(plan.changing(0, day: 1, app: .email, words: "x", everywhere: false)), .dayTaken)
        XCTAssertEqual(refusal(PlanDraft.own(.firm).changing(3, day: 4, app: .email, words: "x", everywhere: false)), nil)
        XCTAssertEqual(refusal(PlanDraft.own(.firm).changing(3, day: 2, app: .email, words: "x", everywhere: false)), .tooClose)
        // The usual words are not the person's own, so they still follow the day.
        plan = try done(PlanDraft.own(.standard).changing(1, day: 0, app: .sms, words: ReminderWords.due, everywhere: true))
        XCTAssertEqual(plan.words, [:])
        XCTAssertEqual(plan.onlyApp, .sms)
        XCTAssertEqual(plan.using(.firm).onlyApp, .sms)
        XCTAssertEqual(plan.flow, .standard)
    }

    func testTheMapOfAnOwnPlan() throws {
        let shape = PlanShape(.own(.standard))
        XCTAssertEqual(shape.dates.count, 3)
        XCTAssertEqual(shape.due.step.schedule.offset_days, 30)
        XCTAssertTrue(shape.steps.allSatisfy(\.branches.isEmpty))
        XCTAssertFalse(shape.links(people: 2, editable: true, answers: false).contains { $0.part == .afterPaid || $0.part == .afterAnswer })
        let one = PlanShape(try done(try done(PlanDraft.own(.gentle).removing(0)).removing(0)))
        XCTAssertTrue(one.dates.isEmpty)
        XCTAssertEqual(one.links(people: 2, editable: true, answers: false).first { $0.part == .people }?.from, [.folders])
        for test in PlanTest.allCases {
            let run = MapRun(shape, test.rows(.own(.standard)), people: 2)
            XCTAssertEqual(run.route, test.route)
            XCTAssertTrue(run.isFull(test == .paid ? .paid : test == .reply ? .answered : .step(shape.due.id), at: run.length))
        }
    }

    // MARK: What the device keeps

    /// Own words in a reminder's sheet were gone when the sheet was closed to look something up.
    func testWordsOfAClosedSheetWaitUntilTheyAreSavedOrTheReminderGoes() {
        let studio = PlanStudio(owner: grant.user.id, disk: disk)
        studio.keep(unsaved: "Hi Dirk, my own words.", for: 2)
        XCTAssertEqual(studio.unsavedWords, [2: "Hi Dirk, my own words."])
        studio.keep(unsaved: nil, for: 2)
        XCTAssertEqual(studio.unsavedWords, [:])
        studio.keep(unsaved: "Again", for: 2)
        studio.run(.remove, on: 2)
        XCTAssertEqual(studio.unsavedWords, [:], "A reminder that is gone keeps nothing")
    }

    func testThePlanWaitsOnThisDeviceForItsAccount() throws {
        let me = grant.user.id, dirk = UUID(), studio = PlanStudio(owner: me, disk: disk)
        XCTAssertEqual(studio.now, .first)
        XCTAssertNil(disk.plan(me), "Nothing is written for a plan nobody has touched")
        studio.choose(.chosen([dirk]), names: [dirk: "Dirk"])
        studio.run(.remove, on: 2)
        XCTAssertEqual(studio.note, .removed)
        studio.apply(studio.plan.changing(0, day: -3, app: .whatsapp, words: "Soon", everywhere: false))
        XCTAssertTrue(studio.isKept)

        let again = PlanStudio(owner: me, disk: disk)
        XCTAssertEqual(again.people, .chosen([dirk]))
        XCTAssertEqual(again.plan.reminders.map(\.day), [-3, 7, 30])
        XCTAssertEqual(again.plan.reminders[0].words, "Soon")
        XCTAssertEqual(again.plan.reminders[0].app, .whatsapp)
        XCTAssertEqual(PlanStudio(owner: UUID(), disk: disk).now, .first, "Another account starts with its own")

        // The open invoice of the same account is a file of its own. Neither takes the other away.
        disk.eraseAll(except: me)
        XCTAssertNotNil(disk.plan(me))
        disk.eraseAll()
        XCTAssertNil(disk.plan(me))
    }

    func testAPlanVayadCouldNotHaveMadeIsNotUsed() throws {
        func plan(_ steps: String, _ clients: String = "") throws -> OwnPlan? {
            try JSONDecoder().decode(SavedPlan.self, from: Data("{\"steps\":[\(steps)]\(clients)}".utf8)).plan
        }
        XCTAssertEqual(try plan(#"{"day":0,"app":"email"}"#)?.people, .all)
        XCTAssertEqual(try plan(#"{"day":0,"app":"email"}"#, ",\"clients\":[]")?.people, .chosen([]))
        XCTAssertNil(try plan(""))
        XCTAssertNil(try plan(#"{"day":7,"app":"email"},{"day":0,"app":"email"}"#))
        XCTAssertNil(try plan(#"{"day":200,"app":"email"}"#))
        XCTAssertNil(try plan(#"{"day":0,"app":"email","words":" "}"#))
        XCTAssertNil(try plan([0, 1, 2, 3].map { #"{"day":\#($0),"app":"email"}"# }.joined(separator: ",")), "Four in a week")
    }

    func testEveryChangeCanBeTakenBack() {
        let studio = PlanStudio(owner: UUID(), disk: disk), first = studio.now
        XCTAssertEqual(studio.plan.flow, .standard)
        studio.run(.copy, on: 1)
        XCTAssertEqual(studio.note, .copied)
        XCTAssertNil(studio.plan.flow)
        studio.run(.earlier, on: 1)
        XCTAssertEqual(studio.note, .refused(.firstStep))
        XCTAssertEqual(studio.note?.canUndo, false)
        studio.undo()
        XCTAssertEqual(studio.now, first)
        XCTAssertFalse(studio.canUndo)
        studio.redo()
        XCTAssertEqual(studio.plan.reminders.count, 5)
        studio.use(.firm)
        XCTAssertEqual(studio.note?.words, "Changed to Firm.")
        XCTAssertEqual(studio.plan.keys, [6, 7, 8, 9, 10, 11])
        XCTAssertFalse(studio.canRedo)
        studio.choose(.all)
        studio.undo()
        XCTAssertTrue(studio.people.isEmpty, "Who it is for can be taken back too")
    }

    func testAnotherReminderUsesTheAppOfAllTheOthers() throws {
        let studio = PlanStudio(owner: UUID(), disk: disk)
        studio.apply(studio.plan.changing(0, day: -3, app: .whatsapp, words: ReminderWords.early, everywhere: true))
        studio.add(at: 4)
        XCTAssertEqual(studio.note, .added)
        XCTAssertEqual(studio.plan.reminders.map(\.day), [-3, 0, 7, 30, 37])
        XCTAssertEqual(studio.plan.onlyApp, .whatsapp)
    }

    func testAnotherAccountOpensItsOwnPlan() {
        let one = UUID(), mine = PlanStudio.open(for: one, disk: disk)
        XCTAssertTrue(PlanStudio.open(for: one, disk: disk) === mine)
        XCTAssertFalse(PlanStudio.open(for: UUID(), disk: disk) === mine)
        let next = PlanStudio.open(for: one, disk: disk)
        XCTAssertFalse(next === mine)
        PlanStudio.forget()
        XCTAssertFalse(PlanStudio.open(for: one, disk: disk) === next)
        PlanStudio.forget()
    }

    func testAClientWhoWasDeletedLeavesThePlan() async {
        let dirk = UUID(), gone = UUID(), studio = PlanStudio(owner: grant.user.id, disk: disk)
        studio.choose(.chosen([gone, dirk]))
        XCTAssertEqual(studio.peopleWords, "2 clients")
        let row = #"[{"id":"\#(dirk.uuidString.lowercased())","name":"Dirk","email":"","phone":"","messenger":"","instagram":"","telegram":"","channel":"","opted_out":false}]"#
        await studio.readNames(ServiceStub.service { _ in .init(body: row) }, grant)
        XCTAssertEqual(studio.people, .chosen([dirk]))
        XCTAssertEqual(studio.peopleWords, "Dirk")
        XCTAssertEqual(studio.shown.clients.map(\.name), ["Dirk"])
    }

    // MARK: Which invoices can start

    private func invoice(_ due: String, client: UUID? = UUID(), name: String = "Dirk", number: String? = "INV-0104") throws -> ListedInvoice {
        let id = UUID().uuidString.lowercased()
        return try JSONDecoder().decode(ListedInvoice.self, from: Data("""
        {"id":"\(id)","root_id":"\(id)","number":\(number.map { "\"\($0)\"" } ?? "null"),"client_id":\(client.map { "\"\($0.uuidString.lowercased())\"" } ?? "null"),
         "client_name":"\(name)","issue_date":"2026-12-20","due_date":"\(due)","currency":"PHP","total":"10000.00","balance":"4000.00","state":"due","saved_at":"2026-12-20T02:00:00Z"}
        """.utf8))
    }
    private func plan(_ invoice: UUID, _ client: ClientCard?, due: String, state: MessagePlan.State = .running, ready: Int? = nil, _ steps: [(String, MessagePlan.Step.Status, String)]) -> MessagePlan {
        MessagePlan(id: UUID(), estimate_id: invoice, number: "INV-0104", client: client, currency: "PHP", balance: "4000.00", due_date: due, state: state, ready: ready,
                    steps: steps.enumerated().map { .init(position: $0.offset + 1, send_on: $0.element.0, channel: .email, words: $0.element.2, status: $0.element.1) })
    }
    private let dirk = ClientCard(name: "Dirk", email: "dirk@example.com")
    private let reminders = PlanDraft.own(.standard).reminders

    func testAnInvoiceStartsWithTheDaysThatAreLeft() throws {
        let soon = ReminderOffer(try invoice("2027-01-20"), client: dirk, reminders: reminders, plans: [], today: today)
        XCTAssertEqual(soon.steps.map(\.send_on), ["2027-01-17", "2027-01-20", "2027-01-27", "2027-02-19"])
        XCTAssertEqual(soon.steps[1].words, "Hi Dirk,\n\n" + ReminderWords.due)
        XCTAssertNil(soon.passedWords)
        XCTAssertEqual(soon.facts(today), "INV-0104 · \(Money.format(string: "4000.00", currency: "PHP")) · due \(Dates.short("2027-01-20"))")
        let late = ReminderOffer(try invoice("2027-01-10"), client: dirk, reminders: reminders, plans: [], today: today)
        XCTAssertEqual(late.steps.count, 3)
        XCTAssertEqual(late.passedWords, "1 date has passed and is left out.")
        XCTAssertTrue(late.dayWords(today).hasPrefix("Today · "))
    }

    func testAnInvoiceThatCannotStartSaysWhy() throws {
        func reason(_ client: ClientCard?, due: String = "2027-01-20", app: AutomationRule.Channel = .email, plans: [MessagePlan] = [], invoice known: ListedInvoice? = nil) throws -> String? {
            let plan = PlanDraft.own([0, 7].map { PlanDraft.reminder(on: $0, in: app) })
            return ReminderOffer(try known ?? invoice(due), client: client, reminders: plan.reminders, plans: plans, today: today).reason
        }
        var away = dirk
        away.opted_out = true
        XCTAssertNil(try reason(dirk))
        XCTAssertEqual(try reason(nil), "This client isn’t in your list yet.")
        XCTAssertEqual(try reason(nil, invoice: invoice("2027-01-20", client: nil, name: " ")), "This invoice has no client yet.")
        XCTAssertEqual(try reason(away), "This client asked for no reminders.")
        XCTAssertEqual(try reason(dirk, due: "2026-12-01"), "Every date of this plan has passed.")
        XCTAssertEqual(try reason(dirk, due: "2030-01-01"), "It’s due more than two years from now.")
        XCTAssertEqual(try reason(dirk, app: .messenger), "No Messenger username yet.")
        XCTAssertEqual(try reason(dirk, app: .sms), "No phone number yet.")
        let known = try invoice("2027-01-20")
        XCTAssertEqual(try reason(dirk, plans: [plan(known.root_id, dirk, due: "2027-01-20", state: .paused, [("2027-01-20", .planned, "x")])], invoice: known), "Reminders are on already.")
        XCTAssertEqual(try reason(away, plans: [plan(known.root_id, away, due: "2027-01-20", state: .opted_out, [("2027-01-20", .planned, "x")])], invoice: known),
                       "This client asked for no reminders.", "Their reminders sleep, so they aren’t on")
        XCTAssertNil(try reason(dirk, plans: [plan(known.root_id, dirk, due: "2027-01-20", state: .finished, [("2027-01-01", .sent, "x")])], invoice: known))
    }

    func testTheMapReachesOnlyWhatWasNotSentYet() throws {
        let id = UUID()
        let running = plan(id, dirk, due: "2027-01-08", ready: 2, [("2027-01-05", .sent, "a"), ("2027-01-08", .planned, "b"), ("2027-01-15", .planned, "c")])
        let change = try XCTUnwrap(ReminderOffer.changes(reminders, [running], today: today).first)
        XCTAssertEqual(change.replaces, running.id)
        XCTAssertEqual(change.steps.map(\.send_on), ["2027-01-10", "2027-01-15", "2027-02-07"], "The one that is ready stays ready, and nothing before it comes again")
        XCTAssertEqual(change.steps[0].words, "Hi Dirk,\n\n" + ReminderWords.due)
        XCTAssertNil(change.passedWords)
        // The same days and words change nothing, and a finished plan is left alone.
        let same = plan(id, dirk, due: "2027-01-20", ReminderOffer(try invoice("2027-01-20"), client: dirk, reminders: reminders, plans: [], today: today)
            .steps.map { ($0.send_on, .planned, $0.words) })
        XCTAssertEqual(ReminderOffer.changes(reminders, [same], today: today), [])
        XCTAssertEqual(ReminderOffer.changes(reminders, [plan(id, dirk, due: "2027-01-20", state: .paid, [("2027-01-20", .planned, "x")])], today: today), [])
    }

    func testReadyRemindersComeFirstAndPausedOnesLast() {
        let next = plan(UUID(), dirk, due: today, [("2027-01-20", .planned, "x")]), ready = plan(UUID(), dirk, due: today, ready: 1, [("2027-01-10", .planned, "x")])
        let paused = plan(UUID(), dirk, due: today, state: .paused, [("2027-01-11", .planned, "x")]), over = plan(UUID(), dirk, due: today, state: .finished, [("2027-01-01", .sent, "x")])
        XCTAssertEqual(MessagePlan.inOrder([paused, next, over, ready]).map(\.id), [ready.id, next.id, paused.id])
        XCTAssertTrue(next.canReturn(today))
        XCTAssertFalse(over.canReturn(today))
        XCTAssertEqual(next.again().steps.map(\.send_on), ["2027-01-20"])
        XCTAssertNotEqual(next.again().id, next.id)
    }

    // MARK: Starting

    /// The service of these tests: two unpaid invoices of one client, and the plans it was given.
    private final class Office: @unchecked Sendable {
        private let lock = NSLock()
        private var kept: [[String: Any]] = []
        private var failing: Set<Int> = []
        private var posts = 0
        let client = UUID().uuidString.lowercased(), invoices = [UUID().uuidString.lowercased(), UUID().uuidString.lowercased()]
        let due = ReminderDraft.day(Dates.today(), plus: 30)

        /// The number of the request that saves the plan and then loses its answer.
        func lose(_ number: Int) { lock.withLock { _ = failing.insert(number) } }
        var asked: Int { lock.withLock { posts } }

        func answer(_ seen: ServiceStub.Seen) throws -> ServiceStub.Answer {
            let path = seen.request.url?.path ?? ""
            if path == "/rest/v1/workspace_clients" {
                return .init(body: #"[{"id":"\#(client)","name":"Dirk","email":"dirk@example.com","phone":"","messenger":"","instagram":"","telegram":"","channel":"","opted_out":false}]"#)
            }
            if path == "/rest/v1/business_profiles" { return .init(body: "[]") }
            if path == "/api/v1/personal/invoices" {
                let rows = invoices.enumerated().map { place, id in
                    #"{"id":"\#(id)","root_id":"\#(id)","number":"INV-010\#(place)","client_id":"\#(client)","client_name":"Dirk","issue_date":"2026-12-20","due_date":"\#(due)","currency":"PHP","total":"10.00","balance":"10.00","state":"due","saved_at":"2026-12-20T02:00:00Z"}"#
                }
                return .init(body: "{\"next\":null,\"invoices\":[\(rows.joined(separator: ","))]}")
            }
            guard path == "/api/v1/personal/messages" else { return .init(status: 404) }
            guard seen.request.httpMethod == "POST", let plan = seen.json else { return try list() }
            let number = lock.withLock { posts += 1; return posts }
            let isKnown = lock.withLock { kept.contains { $0["id"] as? String == plan["id"] as? String } }
            if !isKnown {
                let steps = (plan["steps"] as? [[String: Any]] ?? []).enumerated().map { place, step in step.merging(["position": place + 1, "status": "planned"]) { $1 } }
                lock.withLock { kept.append(["id": plan["id"]!, "estimate_id": plan["estimate_id"]!, "number": NSNull(), "client": NSNull(), "currency": "PHP", "balance": "10.00",
                                             "due_date": due, "state": "running", "ready": NSNull(), "steps": steps]) }
            }
            return lock.withLock { failing.contains(number) } ? .init(status: 503) : try list()
        }
        private func list() throws -> ServiceStub.Answer {
            .init(body: String(decoding: try JSONSerialization.data(withJSONObject: lock.withLock { kept }), as: UTF8.self))
        }
        func refuse() -> ServiceStub.Answer { .init(status: 409, body: #"{"detail":"This invoice already has reminders"}"#) }
    }

    func testReminderStartsOncePerUnpaidInvoice() async throws {
        let office = Office(), service = ServiceStub.service { try office.answer($0) }
        let start = ReminderStart(), desk = MessageDesk(), own = OwnPlan(plan: .own(.gentle), people: .all)
        await start.load(own, desk, service, grant)
        XCTAssertEqual(start.shape, .ready)
        XCTAssertEqual(start.buttonWords, "Start for 2 invoices")
        start.toggle(try XCTUnwrap(start.ready.first))
        XCTAssertEqual(start.buttonWords, "Start for 1 invoice")
        start.toggleAll()
        XCTAssertEqual(start.buttonWords, "Choose an invoice")
        start.toggleAll()
        await start.start(desk, service, grant)
        XCTAssertEqual(start.doneWords, "Reminders are on for 2 invoices")
        XCTAssertEqual(start.firstDay, office.due)
        XCTAssertEqual(desk.plans.count, 2)
        // The same invoices again: the list says that their reminders are on.
        let next = ReminderStart()
        await next.load(own, desk, service, grant)
        XCTAssertEqual(next.stopped.map(\.reason), ["Reminders are on already.", "Reminders are on already."])
        XCTAssertEqual(office.asked, 2)
    }

    func testTheEditorAsksForItsOwnInvoiceOnly() async throws {
        let office = Office(), service = ServiceStub.service { try office.answer($0) }
        let saved = try XCTUnwrap(UUID(uuidString: office.invoices[1])), start = ReminderStart(invoice: saved), desk = MessageDesk()
        let nobody = OwnPlan(plan: .own(.gentle), people: .chosen([]))
        await start.load(nobody, desk, service, grant)
        XCTAssertEqual(start.offers.map(\.id), [saved], "Whoever was chosen for the plan doesn't matter here")
        XCTAssertNil(desk.plan(forSaved: saved, number: "INV-0101", due: office.due))
        await start.start(desk, service, grant)
        XCTAssertEqual(desk.plan(forSaved: saved, number: "", due: "")?.estimate_id, saved)
        XCTAssertNil(desk.plan(forSaved: UUID(), number: "", due: office.due), "An invoice without a number is not another one")

        let paid = ReminderStart(invoice: UUID())
        await paid.load(nobody, desk, service, grant)
        XCTAssertEqual(paid.shape, .ready)
        XCTAssertTrue(paid.offers.isEmpty)
    }

    func testALostAnswerStartsNothingTwice() async throws {
        let office = Office()
        office.lose(1)
        let service = ServiceStub.service { try office.answer($0) }
        let start = ReminderStart(), desk = MessageDesk()
        await start.load(OwnPlan(plan: .own(.gentle), people: .all), desk, service, grant)
        await start.start(desk, service, grant)
        XCTAssertEqual(start.started.count, 1, "The list knows the plan whose answer was lost")
        XCTAssertEqual(start.failed.map(\.reason), ["Vayad couldn’t be reached."])
        await start.start(desk, service, grant)
        XCTAssertEqual(start.doneWords, "Reminders are on for 2 invoices")
        XCTAssertEqual(start.failed, [])
        XCTAssertEqual(Set(desk.plans.map(\.estimate_id)).count, 2)
        XCTAssertEqual(desk.plans.count, 2)
    }

    func testARefusalStopsOnlyItsOwnInvoice() async throws {
        let office = Office()
        let service = ServiceStub.service { seen in
            let first = office.invoices[0]
            return seen.request.httpMethod == "POST" && (seen.json?["estimate_id"] as? String)?.lowercased() == first ? office.refuse() : try office.answer(seen)
        }
        let start = ReminderStart(), desk = MessageDesk()
        await start.load(OwnPlan(plan: .own(.gentle), people: .all), desk, service, grant)
        await start.start(desk, service, grant)
        XCTAssertEqual(start.started.count, 1)
        XCTAssertEqual(start.failed.map(\.reason), ["This invoice already has reminders"])
    }

    func testOnlyTheChosenClientsAreAskedFor() async throws {
        let office = Office(), service = ServiceStub.service { try office.answer($0) }
        let none = try await service.openInvoices(of: .chosen([UUID()]), grant: grant)
        XCTAssertTrue(none.isEmpty)
        let theirs = try await service.openInvoices(of: .chosen([try XCTUnwrap(UUID(uuidString: office.client))]), grant: grant)
        XCTAssertEqual(theirs.map(\.client?.name), ["Dirk", "Dirk"])
        XCTAssertTrue(ServiceStub.requests.contains { $0.request.url?.query?.contains("state=open") == true })
    }
}

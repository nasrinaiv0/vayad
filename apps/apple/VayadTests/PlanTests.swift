import XCTest
@testable import Vayad

/// The rules of the web app's plan builder (planModel.ts, mapShape.ts and mapLayout.ts), and the page's state.
final class PlanTests: XCTestCase {
    /// The plan the service starts with.
    static func template() -> AutomationRule {
        func step(_ name: String, _ day: Int, _ action: AutomationRule.Action, _ checkpoint: Int? = nil) -> AutomationRule.Step {
            var step = AutomationRule.Step(name: name, schedule: .init(offset_days: day), clauses: [.init(when: .open, then: action)])
            step.profile_checkpoint = checkpoint
            return step
        }
        var rule = AutomationRule(name: "Group Invoice Collection", timezone: "Asia/Manila", steps: [
            step("Courtesy reminder", -3, .invoice), step("Collection attempt 1", 0, .due),
            step("Collection attempt 2", 7, .reminder, 7), step("Collection attempt 3", 30, .finalNotice, 30),
        ])
        rule.policy.max_sends = 4
        return rule
    }

    private func done(_ outcome: PlanDraft.Outcome, file: StaticString = #filePath, line: UInt = #line) throws -> PlanDraft {
        switch outcome {
        case .success(let change): return change.plan
        case .failure(let problem):
            XCTFail(problem.words, file: file, line: line)
            throw problem
        }
    }
    private func days(_ plan: PlanDraft) -> [Int] { plan.rule.steps.map(\.schedule.offset_days) }
    private func refusal(_ outcome: PlanDraft.Outcome) -> PlanDraft.Problem? { if case .failure(let problem) = outcome { problem } else { nil } }

    func testANewStepGetsAFreeDayBetweenItsNeighbours() throws {
        let plan = PlanDraft(Self.template())
        let more = try done(plan.inserting(.reminder, at: 2))
        XCTAssertEqual(days(more), [-3, 0, 3, 7, 30])
        XCTAssertEqual(more.keys, [1, 2, 5, 3, 4])
        XCTAssertEqual(more.rule.policy.max_sends, 5, "A new message is meant to go out")
        XCTAssertEqual(days(try done(plan.inserting(.wait, at: 0))), [-7, -3, 0, 7, 30])
        XCTAssertEqual(days(try done(plan.inserting(.tell, at: 4))), [-3, 0, 7, 30, 37])
        let firm = PlanDraft(PlanStarter.all(from: Self.template())[2].rule)
        XCTAssertEqual(refusal(firm.inserting(.reminder, at: 1)), .weekIsFull)
        XCTAssertEqual(try done(plan.inserting(.stop, at: 4)).rule.steps.last?.otherwise, .stop)
        XCTAssertEqual(try done(plan.inserting(.stop, at: 1)).rule.steps[1].clauses.first?.then, .stop)
    }

    func testTheDaySevenAndThirtyChecksStay() throws {
        let plan = PlanDraft(Self.template())
        guard case .success(let change) = plan.removing(2) else { return XCTFail("The step can go") }
        XCTAssertEqual(change.kept, [7])
        XCTAssertTrue(change.plan.rule.steps[2].isQuietCheck)
        XCTAssertEqual(change.plan.keys, plan.keys)
        XCTAssertEqual(refusal(change.plan.removing(2)), .checkStays(7))
        XCTAssertEqual(refusal(change.plan.moving(2, by: 1)), .checkKeepsItsDay(7))
        XCTAssertEqual(try done(change.plan.moving(1, by: 1)).rule.steps.map(\.name), ["Courtesy reminder", "Collection attempt 1", "Collection attempt 3"])
        var late = plan.rule.steps[3]
        late.schedule.offset_days = 40
        XCTAssertEqual(days(try done(plan.saving(late, at: 3))), [-3, 0, 7, 30, 40])
    }

    func testMovingACopyAndTheAnswerKeepTheDates() throws {
        let plan = PlanDraft(Self.template())
        let moved = try done(plan.moving(0, by: 1))
        XCTAssertEqual(moved.rule.steps.prefix(2).map(\.name), ["Collection attempt 1", "Courtesy reminder"])
        XCTAssertEqual(days(moved), days(plan))
        XCTAssertEqual(moved.keys, [2, 1, 3, 4])
        XCTAssertEqual(refusal(plan.moving(0, by: -1)), .firstStep)
        XCTAssertEqual(refusal(plan.moving(3, by: 1)), .lastStep)
        XCTAssertEqual(try done(plan.copying(3)).rule.steps.last?.name, "Collection attempt 3 (copy)")
        let asked = try done(plan.answering(.review))
        XCTAssertEqual(asked.answer, .review)
        XCTAssertEqual(asked.rule.steps[0].ownClauses(.review), plan.rule.steps[0].clauses)
        XCTAssertEqual(try done(asked.inserting(.reminder, at: 4)).rule.steps[4].clauses.first?.when, .answered)
        XCTAssertEqual(try done(asked.answering(nil)).rule, plan.rule)
    }

    func testTwelveStepsAreTheMost() throws {
        var plan = PlanDraft(Self.template())
        while plan.rule.steps.count < AutomationRule.stepLimit { plan = try done(plan.inserting(.wait, at: plan.rule.steps.count)) }
        XCTAssertEqual(refusal(plan.inserting(.wait, at: 12)), .fullPlan)
        XCTAssertEqual(refusal(plan.copying(11)), .fullPlan)
    }

    func testReadyMadeFlowsKeepTheOwnersChoices() {
        let template = Self.template(), starters = PlanStarter.all(from: template)
        XCTAssertEqual(starters.map { $0.rule.steps.count }, [3, 4, 6, 5])
        XCTAssertEqual(starters.map(\.rule.policy.max_sends), [3, 4, 6, 5])
        XCTAssertEqual(starters.map { PlanStarter.matching($0.rule, in: starters)?.id }, [.gentle, .standard, .firm, .deposit])
        var own = template
        own.timezone = "Europe/Paris"
        own.policy.business_days_only = true
        let firm = starters[2].applied(to: own, in: starters)
        XCTAssertEqual([firm.name, firm.timezone], ["Firm collection", "Europe/Paris"])
        XCTAssertTrue(firm.policy.business_days_only)
        own.name = "Mine"
        XCTAssertEqual(starters[0].applied(to: own, in: starters).name, "Mine")
        XCTAssertNil(PlanStarter.matching(template, in: Array(starters.dropFirst(2))))
    }

    func testAHintSaysWhyACheckDoesNothing() {
        let clauses: [AutomationRule.Clause] = [.init(when: .open, then: .reminder), .init(when: PlanCheck.partial.condition, then: .notify),
                                                .init(when: PlanCheck.reply.condition, then: .reminder)]
        XCTAssertNil(PlanCheck.hint(for: clauses, at: 0))
        XCTAssertEqual(PlanCheck.hint(for: clauses, at: 1)?.words(large: ""), "“Money is owed and nobody answered” can match first. Move this up to check it earlier.")
        XCTAssertEqual(PlanCheck.hint(for: clauses, at: 2), .holds(.reply))
        XCTAssertEqual(PlanCheck.allCases.map { PlanCheck($0.condition) }, PlanCheck.allCases)
        let own = AutomationRule.Condition.all([.fact(.overdue, is: false), .not(.payment([.paid, .overpaid]))])
        XCTAssertEqual(own.words(large: ""), "All of these: The invoice isn’t late, Not this: Payment is one of these: Paid, Overpaid")
        XCTAssertEqual(own.short, "Own check")
    }

    func testTheMapBranchesAndCountsItsColumns() throws {
        var plan = PlanDraft(Self.template())
        XCTAssertEqual(PlanShape(plan).columns, 3)
        plan = try done(plan.inserting(.condition, at: 2))
        plan = try done(plan.inserting(.wait, at: 5))
        let shape = PlanShape(plan)
        XCTAssertEqual(shape.dates.map(\.branches.count), [0, 0, 3, 0])
        XCTAssertEqual(shape.due.step.profile_checkpoint, 30)
        XCTAssertEqual(shape.after.count, 1)
        XCTAssertEqual(shape.columns, 6)
        let links = shape.links(people: 3, editable: true)
        XCTAssertEqual(links.first { $0.part == .people }?.from.count, 6, "Every branch has a line of its own")
        XCTAssertEqual(links.last?.to, [.addLast])
        XCTAssertFalse(shape.links(people: 3, editable: false).contains { $0.part == .afterPaid || $0.part == .afterAnswer || $0.part == .end })
    }

    func testLinesLeaveAndReachTheMiddleOfTheirBoxes() {
        let boxes: [MapBox: CGRect] = [.check: CGRect(x: 100, y: 0, width: 100, height: 40), .paid: CGRect(x: 0, y: 80, width: 80, height: 50),
                                       .answered: CGRect(x: 111, y: 80, width: 80, height: 50), .person(0): CGRect(x: 0, y: 200, width: 100, height: 40),
                                       .person(1): CGRect(x: 200, y: 200, width: 100, height: 40)]
        let one = MapWire.all([MapLink(.outcomes, from: [.check], to: [.paid, .answered, .step(9)])], in: boxes)
        XCTAssertEqual(one.map(\.corners), [[CGPoint(x: 150, y: 40), CGPoint(x: 150, y: 60), CGPoint(x: 40, y: 60), CGPoint(x: 40, y: 80)],
                                            [CGPoint(x: 150, y: 40), CGPoint(x: 150, y: 80)]])
        let rows = MapWire.all([MapLink(.people, from: [.paid, .answered], to: [.person(0), .person(1)])], in: boxes)
        XCTAssertEqual(rows.count, 4)
        XCTAssertEqual(Set(rows.map(\.id)).count, 4)
        XCTAssertEqual(rows[0].corners.last, rows[2].corners.first)
        XCTAssertEqual(rows[3].corners.last, CGPoint(x: 250, y: 200))
    }

    private func row(_ id: Int, _ branch: String = "if", _ action: AutomationRule.Action = .reminder, _ route: AutomationRule.Route = .outstanding, _ block: String? = nil) -> AutomationForecast.Row {
        .init(id: id, name: "", date: Date(), note: "", branch: branch, action: action, route: route, block: block)
    }

    func testTheLightStopsAtEveryCircleOnItsWay() throws {
        var plan = PlanDraft(Self.template())
        plan = try done(plan.inserting(.condition, at: 2))
        plan = try done(plan.inserting(.wait, at: 5))
        let shape = PlanShape(plan), late = shape.after[0], asks = shape.dates[2]
        let run = MapRun(shape, [row(0), row(1), row(2, "else-if-1", .notify), row(3, "if", .reminder, .outstanding, "missed run"), row(4), row(5, "else", .note)], people: 3)
        XCTAssertEqual(run.length, 12, "Folders, dates, people, check, still due and the step after it")
        XCTAssertTrue(run.isFull(.folders, at: 2))
        XCTAssertFalse(run.isFull(.folders, at: 1))
        XCTAssertFalse(run.isLit(.init(part: .dates, index: 0), at: 2), "The light waits until the circle is full")
        XCTAssertTrue(run.isLit(.init(part: .dates, index: 0), at: 3))
        XCTAssertFalse(run.isLit(.init(part: .dates, index: 3), at: 12), "A missed step never ran")
        XCTAssertTrue(run.isFull(.branch(asks.id, 1), at: 4))
        XCTAssertFalse(run.isFull(.branch(asks.id, 0), at: 12))
        XCTAssertTrue(run.isLit(.init(part: .people, index: 3), at: 5))
        XCTAssertFalse(run.isFull(.step(late.id), at: 11))
        XCTAssertTrue(run.isFull(.step(late.id), at: run.length))

        let paid = MapRun(PlanShape(plan), [row(0, "else", .note, .paid)], people: 2)
        XCTAssertEqual(paid.route, .paid)
        XCTAssertTrue(paid.isFull(.paid, at: paid.length))
        XCTAssertFalse(paid.isFull(.step(shape.due.id), at: paid.length))
        XCTAssertEqual(MapRun().length, 0)
    }

    func testTheExampleMessageIsFilledIn() {
        let example = MessageExample(business: "NasrinAI $1 {{x}}", due: "Jan 24, 2027", amount: "₱25,000.00")
        XCTAssertEqual(example.filling("Hi {{client_name}}, {{ invoice_number }} for {{amount_due}} is due {{due_date}}. {{business_name}} {{later}}"),
                       "Hi Dirk, INV-0044 for ₱25,000.00 is due Jan 24, 2027. NasrinAI $1 {{x}} {{later}}")
    }

    // MARK: The page

    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))

    @MainActor private func studio(_ preview: @escaping @Sendable () -> ServiceStub.Answer = { .init(status: 500) }) async throws -> (PlanStudio, AccountService) {
        let template = String(decoding: try AccountService.json(Self.template()), as: UTF8.self)
        let service = ServiceStub.service { request in
            request.request.url?.path.hasSuffix("/template") == true ? .init(body: template) : preview()
        }
        let studio = PlanStudio()
        await studio.load(service, grant)
        XCTAssertEqual(studio.shape, .ready)
        return (studio, service)
    }

    @MainActor func testEveryChangeCanBeTakenBack() async throws {
        let (studio, _) = try await studio()
        XCTAssertEqual(studio.starter?.id, .standard)
        let first = try XCTUnwrap(studio.plan)
        studio.run(.copy, on: 1)
        XCTAssertEqual(studio.note?.words, "Copied “Courtesy reminder”.")
        XCTAssertNil(studio.starter)
        studio.run(.earlier, on: 1)
        XCTAssertEqual(studio.note, .refused(.firstStep))
        XCTAssertEqual(studio.note?.canUndo, false)
        studio.undo()
        XCTAssertEqual(studio.plan, first)
        XCTAssertFalse(studio.canUndo)
        studio.redo()
        XCTAssertEqual(studio.plan?.rule.steps.count, 5)
        studio.use(studio.starters[2])
        XCTAssertEqual(studio.note?.words, "Changed to Firm.")
        XCTAssertEqual(studio.plan?.keys, [6, 7, 8, 9, 10, 11])
        XCTAssertFalse(studio.canRedo)
        studio.run(.remove, on: 9)
        XCTAssertEqual(studio.note, .kept([7]))
    }

    @MainActor func testAnAnswerBelongsToOnePlanOnly() async throws {
        let (studio, service) = try await studio { .init(status: 422, body: #"{"detail":"Step 2 'Collection attempt 1' is too close to step 1."}"#) }
        XCTAssertTrue(studio.isChecking)
        await studio.check(service, grant, after: .zero)
        XCTAssertEqual(studio.failure, .service("Step 2 'Collection attempt 1' is too close to step 1."))
        XCTAssertEqual(studio.problems, [1: ["Step 2 'Collection attempt 1' is too close to step 1."]])
        studio.scenario = .paid
        XCTAssertNil(studio.failure)
        XCTAssertTrue(studio.isChecking)
        studio.due = studio.issue.addingTimeInterval(-3 * 86_400)
        await studio.check(service, grant, after: .zero)
        XCTAssertEqual(studio.failure, .dueFirst)
    }

    @MainActor func testAnotherAccountStartsWithItsOwnPlan() {
        let one = UUID(), day = Date()
        let mine = PlanStudio.open(for: one, issue: day, due: day)
        XCTAssertTrue(PlanStudio.open(for: one, issue: day, due: day) === mine)
        XCTAssertFalse(PlanStudio.open(for: UUID(), issue: day, due: day) === mine)
        XCTAssertFalse(PlanStudio.open(for: one, issue: day, due: day) === mine)
    }

    func testEveryTestSituationIsOneTheServiceTakes() {
        XCTAssertEqual(PlanScenario.allCases.map { $0.facts.outstanding_minor == 0 }, PlanScenario.allCases.map { $0 == .paid })
        XCTAssertEqual(PlanScenario.common + PlanScenario.others, PlanScenario.allCases)
        XCTAssertEqual(PlanScenario.reviews.count, 7)
    }

    @MainActor func testALongerPlanGoesThroughADryRun() async throws {
        let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil))
        let service = ServiceStub.service { seen in
            .init(body: seen.request.url?.lastPathComponent == "preview" ? try PlanWorld.preview(seen.body) : try PlanWorld.template())
        }
        let studio = PlanStudio()
        await studio.load(service, grant)
        studio.use(try XCTUnwrap(studio.starters.first { $0.id == .firm }))
        for (kind, place) in [(PlanDraft.StepKind.condition, 5), (.stop, 7)] {
            XCTAssertTrue(studio.apply(try XCTUnwrap(studio.plan).inserting(kind, at: place)))
        }
        await studio.check(service, grant, after: .zero)
        let rows = try XCTUnwrap(studio.forecast).rows
        XCTAssertEqual(rows.map(\.branch), ["if", "if", "if", "if", "if", "else", "if", "else"])
        XCTAssertEqual(rows.last?.action, .stop)
        XCTAssertEqual(rows.filter(\.wouldSend).count, 6)
        XCTAssertEqual(PlanShape(try XCTUnwrap(studio.plan)).columns, 8, "Five dates, one of them with three branches, and one more")
    }

    func testDaysAgainstTheDueDateAndTheClock() {
        XCTAssertEqual(AutomationForecast.Row.distance("2027-01-31", due: "2027-01-31"), "On the due date")
        XCTAssertEqual(AutomationForecast.Row.distance("2027-01-30", due: "2027-01-31"), "1 day before due")
        XCTAssertEqual(AutomationForecast.Row.distance("2027-01-28", due: "2027-01-31"), "3 days before due")
        XCTAssertEqual(AutomationForecast.Row.distance("2027-02-01", due: "2027-01-31"), "1 day overdue")
        XCTAssertEqual(AutomationForecast.Row.distance("2027-03-02", due: "2027-01-31"), "30 days overdue")
        for clock in ["00:00", "09:00", "21:45", "23:59"] { XCTAssertEqual(PlanClock.text(PlanClock.date(clock)), clock) }
        XCTAssertEqual(PlanClock.text(Date(timeIntervalSinceReferenceDate: -60)), "23:59")
    }
}

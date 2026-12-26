#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Home, Clients and Automation with a made-up account. Nothing is requested.
@MainActor final class WorkScreensTests: XCTestCase {
    private func picture(_ name: String, dark: Bool = false, after seconds: Double = 1.2, _ view: some View) async throws {
        let window = try show(view)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(seconds))
        save(window, "work-\(name)")
    }

    func testHomeScreens() async throws {
        func home(_ world: WorkWorld) -> some View { world.screen(HomeView(onNewInvoice: {}, onSetup: {}, onOpen: { _ in }, onOpenDraft: { _ in }, onNotices: {})) }
        let work = try await WorkWorld()
        defer { work.close() }
        try await picture("home", home(work))
        try await picture("home-dark", dark: true, home(work))
        try await picture("home-large", home(work).dynamicTypeSize(.accessibility2))
        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("home-new", home(new))
        let free = try await WorkWorld(premium: false)
        defer { free.close() }
        free.draft.clientName = "Dirk"
        try await picture("home-free-dark", dark: true, home(free))
        guard case .ready(let report) = work.account.owed.state else { return XCTFail("Nothing owed") }
        try await picture("owed", work.screen(OwedPage(report: report)))
    }

    func testClientScreens() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        let list = ClientsView(query: .constant(""), opensMatch: .constant(false))
        let page = ClientProfileView(id: try XCTUnwrap(UUID(uuidString: WorkWorld.dirk)), name: "Dirk")
        try await picture("clients", work.screen(list))
        try await picture("clients-dark", dark: true, work.screen(list))
        try await picture("client", work.screen(page))
        try await picture("client-dark", dark: true, work.screen(page))
        try await picture("client-large", work.screen(page).dynamicTypeSize(.accessibility2))
        let card = ClientCard(name: "Dirk", email: "dirk@example.com", phone: "+639170000001", messenger: "dirk.v", telegram: "dirk_v", channel: "whatsapp")
        try await picture("client-settings", work.sheet(ClientEditor(card: card, isNew: false) { _ in }))
        let open = ClientProfile.Estimate(id: UUID(), number: "EST-104", due_date: WorkWorld.day(0), currency: "PHP", total: "10000.00", balance: "10000.00", state: .due)
        try await picture("payment-dark", dark: true, work.sheet(PaymentSheet(form: PaymentForm(open), client: UUID()) { _, _ in }))
        try await picture("client-design", work.sheet(ClientDesignSheet(client: card, current: nil) { _ in }))
        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("clients-new", new.screen(list))
    }

    func testAutomationScreens() async throws {
        let work = try await WorkWorld(answers: ["/api/v1/personal/messages": "[]"])
        defer { work.close() }
        let page = work.screen(ReminderPreviewView())
        // The first picture shows the light on its way, the second where it ends.
        try await picture("automation", after: 3, page)
        try await picture("automation-dark", dark: true, after: 8, page)
        try await picture("automation-large", page.dynamicTypeSize(.accessibility2))

        let grant = try XCTUnwrap(work.account.grant), studio = PlanStudio.open(for: grant.user.id, issue: Date(), due: Date())
        let firm = try XCTUnwrap(studio.starters.first { $0.id == .firm })
        studio.use(firm)
        for (kind, place) in [(PlanDraft.StepKind.condition, 5), (.stop, 7)] {
            let plan = try XCTUnwrap(studio.plan)
            XCTAssertTrue(studio.apply(plan.inserting(kind, at: place)))
        }
        try await picture("automation-wide", after: 8, page)
        await studio.check(work.account.service, grant, after: .zero)
        XCTAssertNotNil(studio.forecast)

        let example = MessageExample(business: "NasrinAI Software Development", due: "Feb 14, 2027", amount: "₱25,000.00")
        func sheet(_ sheet: PlanSheet) -> some View { work.sheet(PlanSheetView(sheet: sheet, studio: studio, currency: "PHP", example: example)) }
        let keys = try XCTUnwrap(studio.plan?.keys)
        try await picture("plan-step", sheet(.step(keys[1])))
        try await picture("plan-checks-dark", dark: true, sheet(.step(keys[5])))
        try await picture("plan-add", sheet(.add(2)))
        try await picture("plan-flows-dark", dark: true, sheet(.starters))
        try await picture("plan-details", sheet(.details))
        try await picture("plan-schedule", work.screen(MainPage("Automation") {
            SchedulePanel(studio: studio, plan: studio.plan ?? PlanDraft(PlanTests.template()), example: example)
        }))
        try await picture("plan-test-dark", dark: true, work.screen(MainPage("Automation") { DryRunPanel(studio: studio) }))

        let free = try await WorkWorld(premium: false)
        defer { free.close() }
        try await picture("automation-free", free.screen(ReminderPreviewView()))
    }

    func testMessageScreens() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        try await picture("messages", after: 3, work.screen(ReminderPreviewView()))
        try await picture("messages-dark", dark: true, after: 3, work.screen(ReminderPreviewView()))
        try await picture("messages-large", work.screen(MainPage("Automation") { ReadyToSend { _ in } }).dynamicTypeSize(.accessibility2))

        let grant = try XCTUnwrap(work.account.grant), service = work.account.service, desk = MessageDesk()
        await desk.load(service, grant)
        let ready = try XCTUnwrap(desk.ready.first)
        try await picture("message-plan", work.sheet(MessagePlanSheet(id: ready.id, desk: desk)))

        let id = try XCTUnwrap(UUID(uuidString: WorkWorld.dirk))
        let card = try await service.card(id, grant: grant), profile = try await service.client(id, grant: grant)
        let estimate = try XCTUnwrap(profile.estimates.first(where: \.isOpen))
        let form = work.sheet(ReminderPlanForm(estimate: estimate, client: card, desk: desk) {})
        try await picture("reminder-form", form)
        try await picture("reminder-form-dark", dark: true, form)
        let line = try XCTUnwrap(ReminderDraft(estimate: estimate.id, due: estimate.due_date, client: card.name, app: .messenger).lines.first)
        try await picture("reminder-line", work.screen(ReminderLinePage(line: line, estimate: estimate, client: card, sender: desk.sender) { _ in }))
    }

    func testRoutineScreens() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        try await picture("recurring", work.screen(RecurringView()))
        try await picture("recurring-dark", dark: true, work.screen(RecurringView()))
        try await picture("history", work.screen(AutomationHistoryView()))

        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("history-new-dark", dark: true, new.screen(AutomationHistoryView()))

        let follows = try await WorkWorld(answers: ["/api/v1/capabilities": RoutineWorld.capabilities(followUps: true)])
        defer { follows.close() }
        try await picture("follow-ups", after: 3, follows.screen(ReminderPreviewView()))
        try await picture("follow-ups-dark", dark: true, after: 3, follows.screen(ReminderPreviewView()))
        let grant = try XCTUnwrap(follows.account.grant), desk = FollowUpDesk()
        await desk.load(follows.account.service, grant)
        let asked = try XCTUnwrap(desk.data?.items.first { $0.reason == .question })
        try await picture("follow-up", follows.sheet(FollowUpSheet(item: asked, desk: desk)))
    }
}
#endif

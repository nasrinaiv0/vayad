#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Home, Clients and Automation with a made-up account. Nothing is requested.
@MainActor final class WorkScreensTests: XCTestCase {
    private func picture(_ name: String, dark: Bool = false, on screen: SmallScreen? = nil, after seconds: Double = 1.2, _ view: some View) async throws {
        let window = try show(view, on: screen)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { close(window) }
        try await Task.sleep(for: .seconds(seconds))
        save(window, "work-\(name)")
    }

    func testClosingFixtureRemovesItsReminderPlanBeforeAnotherAccountStarts() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        let owner = work.draft.owner
        PlanStudio.open(for: owner).choose(.all)
        XCTAssertNotNil(DraftDisk.standard.plan(owner))
        work.close()
        XCTAssertNil(DraftDisk.standard.plan(owner))
        let next = try await WorkWorld(premium: false)
        defer { next.close() }
        XCTAssertNotEqual(next.draft.owner, owner)
    }

    func testHomeScreens() async throws {
        func home(_ world: WorkWorld) -> some View { world.screen(HomeView(onNewInvoice: {}, onResume: {}, onSetup: {}, onOpen: { _ in }, onOwed: { _ in }, onOpenDraft: { _ in }, onNotices: {})) }
        let work = try await WorkWorld()
        defer { work.close() }
        try await picture("home", home(work))
        try await picture("home-dark", dark: true, home(work))
        try await picture("home-large", home(work).dynamicTypeSize(.accessibility2))
        guard case .ready(let report) = work.account.owed.state else { return XCTFail("Nothing owed") }
        try await picture("owed", work.screen(OwedPage(report: report)))
        work.close()
        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("home-new", home(new))
        new.close()
        let free = try await WorkWorld(premium: false)
        defer { free.close() }
        free.draft.clientName = "Dirk"
        try await picture("home-free-dark", dark: true, home(free))
    }

    /// The longest name, number and amount on the narrowest phone. Nothing runs off the screen or breaks inside a number.
    func testLongContentOnASmallPhone() async throws {
        let work = try await WorkWorld(long: true)
        defer { work.close() }
        let home = work.screen(HomeView(onNewInvoice: {}, onResume: {}, onSetup: {}, onOpen: { _ in }, onOwed: { _ in }, onOpenDraft: { _ in }, onNotices: {}))
        try await picture("long-home", on: .narrow, home)
        try await picture("long-home-large", on: .narrow, home.dynamicTypeSize(.accessibility3))
        let notices = work.account.notices
        try await picture("long-notices", on: .narrow, work.screen(NoticesView(notices: notices, retry: {}) { _ in }))
        guard case .ready(let report) = work.account.owed.state else { return XCTFail("Nothing owed") }
        try await picture("long-owed-large", on: .narrow, work.screen(OwedPage(report: report)).dynamicTypeSize(.accessibility3))
    }

    /// The main button of a sheet stays on the screen of the smallest phone, whatever stands above it.
    func testSheetsOnASmallPhone() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        let grant = try XCTUnwrap(work.account.grant), studio = PlanStudio.open(for: grant.user.id), desk = MessageDesk()
        studio.choose(.all)
        await desk.load(work.account.service, grant)
        func sheet(_ sheet: PlanSheet) -> some View { work.sheet(PlanSheetView(sheet: sheet, studio: studio, desk: desk)) }
        try await picture("small-start", on: .narrow, after: 3, sheet(.start))
        try await picture("small-start-side", on: .landscape, after: 3, sheet(.start))
        try await picture("small-step", on: .narrow, sheet(.step(studio.plan.keys[1])).dynamicTypeSize(.xxxLarge))
        try await picture("small-client", on: .narrow, work.sheet(ClientEditor(card: ClientCard(name: "Dirk"), isNew: true) { _ in }).dynamicTypeSize(.xxxLarge))
        let open = ClientProfile.Estimate(id: UUID(), number: WorkWorld.longNumber, due_date: WorkWorld.day(0), currency: "PHP",
                                          total: WorkWorld.longAmount, balance: WorkWorld.longAmount, state: .due)
        try await picture("small-payment-side", on: .landscape, work.sheet(PaymentSheet(form: PaymentForm(open), client: UUID()) { _, _ in }))
        let ready = try XCTUnwrap(desk.ready.first)
        try await picture("small-codes", on: .narrow, work.screen(CallingCodeList(region: .constant("PH"))))
        try await picture("small-zones", on: .narrow, work.screen(ZoneChooser(zone: .constant("Asia/Manila"))))
        try await picture("small-message", on: .narrow, work.sheet(MessagePlanSheet(id: ready.id, desk: desk) { _ in }))
    }

    func testClientScreens() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        let list = ClientsView(query: .constant(""), opensMatch: .constant(false))
        let page = ClientProfileView(id: try XCTUnwrap(UUID(uuidString: WorkWorld.dirk)), name: "Dirk") { _ in }
        try await picture("clients", work.screen(list))
        try await picture("clients-dark", dark: true, work.screen(list))
        try await picture("client", work.screen(page))
        try await picture("client-dark", dark: true, work.screen(page))
        try await picture("client-large", work.screen(page).dynamicTypeSize(.accessibility2))
        let card = ClientCard(name: "Dirk", email: "dirk@example.com", phone: "+639170000001", messenger: "dirk.v", telegram: "dirk_v", channel: "whatsapp")
        try await picture("client-settings", work.sheet(ClientEditor(card: card, isNew: false) { _ in }))
        let open = ClientProfile.Estimate(id: UUID(), number: "INV-0104", due_date: WorkWorld.day(0), currency: "PHP", total: "10000.00", balance: "10000.00", state: .due)
        try await picture("payment-dark", dark: true, work.sheet(PaymentSheet(form: PaymentForm(open), client: UUID()) { _, _ in }))
        try await picture("client-design", work.sheet(ClientDesignSheet(client: card, current: nil, usual: ClientDesign()) { _ in }))
        work.close()
        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("clients-new", new.screen(list))
    }

    func testAutomationScreens() async throws {
        let work = try await WorkWorld(answers: ["/api/v1/personal/messages": "[]"])
        defer { work.close() }
        let grant = try XCTUnwrap(work.account.grant), studio = PlanStudio.open(for: grant.user.id), desk = MessageDesk()
        let page = work.screen(ReminderPreviewView())
        // The first picture shows the light on its way, the second where it ends.
        try await picture("automation", after: 3, page)
        try await picture("automation-dark", dark: true, after: 8, page)
        try await picture("automation-large", page.dynamicTypeSize(.accessibility2))
        try await picture("automation-small", on: .narrow, after: 8, page)

        func sheet(_ sheet: PlanSheet) -> some View { work.sheet(PlanSheetView(sheet: sheet, studio: studio, desk: desk)) }
        try await picture("plan-clients", sheet(.clients))
        try await picture("plan-clients-dark", dark: true, sheet(.start))
        studio.use(.firm)
        let dirk = try XCTUnwrap(UUID(uuidString: WorkWorld.dirk))
        studio.choose(.chosen([dirk]), names: [dirk: "Dirk"])
        try await picture("automation-wide", after: 8, page)
        try await picture("plan-step", sheet(.step(studio.plan.keys[1])))
        try await picture("plan-flows-dark", dark: true, sheet(.flows))
        try await picture("plan-review", sheet(.info(.review)))
        try await picture("plan-test-dark", dark: true, work.screen(MainPage("Automation") { PlanTestCard(studio: studio) }))

        studio.choose(.all)
        try await picture("reminders-start", after: 3, sheet(.start))
        try await picture("reminders-start-dark", dark: true, after: 3, sheet(.start))
        try await picture("reminders-start-large", after: 3, sheet(.start).dynamicTypeSize(.accessibility2))

        work.close()
        let free = try await WorkWorld(premium: false)
        defer { free.close() }
        try await picture("automation-free", free.screen(ReminderPreviewView()))
    }

    func testMessageScreens() async throws {
        let work = try await WorkWorld()
        defer { work.close() }
        try await picture("messages", after: 3, work.screen(ReminderPreviewView()))
        try await picture("messages-dark", dark: true, after: 3, work.screen(ReminderPreviewView()))
        let grant = try XCTUnwrap(work.account.grant), service = work.account.service, desk = MessageDesk()
        try await picture("messages-large", work.screen(MainPage("Automation") { ReadyToSend(desk: desk) { _ in } }).dynamicTypeSize(.accessibility2))
        await desk.load(service, grant)
        let studio = PlanStudio.open(for: grant.user.id)
        try await picture("reminders-change-dark", dark: true, work.sheet(PlanSheetView(sheet: .change, studio: studio, desk: desk)))
        let ready = try XCTUnwrap(desk.ready.first)
        try await picture("message-plan", work.sheet(MessagePlanSheet(id: ready.id, desk: desk) { _ in }))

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

        work.close()
        let new = try await WorkWorld(new: true)
        defer { new.close() }
        try await picture("history-new-dark", dark: true, new.screen(AutomationHistoryView()))

        new.close()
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

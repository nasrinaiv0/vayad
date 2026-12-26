#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Home, Clients and Automation with a made-up account. Nothing is requested.
@MainActor final class WorkScreensTests: XCTestCase {
    private func picture(_ name: String, dark: Bool = false, _ view: some View) async throws {
        let window = try show(view)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(1.2))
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
}
#endif

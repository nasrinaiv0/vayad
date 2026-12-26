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
}
#endif

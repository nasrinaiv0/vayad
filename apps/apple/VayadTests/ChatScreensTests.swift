#if os(iOS)
import SwiftUI
import LocalAuthentication
import XCTest
@testable import Vayad

/// Presents the real chat sheet with made-up messages. It needs no account, sign-in or request.
@MainActor final class ChatScreensTests: XCTestCase {
    private struct Host: View {
        var body: some View {
            Color.clear.sheet(isPresented: .constant(true)) { ChatSheet { _ in } }
        }
    }

    /// Nobody is signed in, and nothing is read from this device.
    private struct Nothing: SessionVault {
        let holdsSession = false
        func save(_ session: SavedSession) -> Bool { false }
        func open(_ context: LAContext?) async throws -> SavedSession? { nil }
        func erase() {}
    }

    private func messageField(in view: UIView) -> UITextView? {
        if let field = view as? UITextView, field.isEditable { return field }
        for child in view.subviews {
            if let field = messageField(in: child) { return field }
        }
        return nil
    }

    func testChatSheetScreens() async throws {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)), chats: ChatStore(reader: nil))
        defer { draft.cancel() }
        // The bar that sits above the tabs.
        let home = try show(Color(.systemGroupedBackground).ignoresSafeArea().safeAreaInset(edge: .bottom) {
            AssistantComposer(onSend: { _ in }, onNewInvoice: {}, onAddClient: {}, onTemplates: {})
        })
        try await Task.sleep(for: .seconds(1))
        save(home, "chat-bar")
        home.isHidden = true

        let window = try show(Host().environment(draft).environment(NativeAccount(vault: Nothing())))
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(2))
        save(window, "chat-empty")

        // Return adds a line and sends nothing.
        let field = try XCTUnwrap(messageField(in: window))
        XCTAssertTrue(field.becomeFirstResponder())
        let oneLine = field.bounds.height
        field.insertText("Create an invoice")
        field.insertText("\n")
        field.insertText("for Dirk")
        try await Task.sleep(for: .seconds(1))
        XCTAssertEqual(field.text, "Create an invoice\nfor Dirk")
        XCTAssertTrue(draft.chats.history.isEmpty, "Only the Send button sends")
        save(window, "chat-typing")
        // SwiftUI may replace the field while it takes focus, so measure the one on screen now.
        let grown = try XCTUnwrap(messageField(in: window))
        XCTAssertGreaterThan(grown.bounds.height, oneLine, """
            The field grows with its text (same field: \(grown === field), content: \(grown.contentSize.height), \
            line limit: \(grown.textContainer.maximumNumberOfLines), scrolls: \(grown.isScrollEnabled))
            """)

        for _ in 0..<60 where grown.hasText { grown.deleteBackward() }
        XCTAssertFalse(grown.hasText)
        grown.resignFirstResponder()
        draft.chats.send("Create an invoice\nfor Dirk, 3 hours of design x 1500")
        draft.chats.send("Show me the templates")
        try await Task.sleep(for: .seconds(1))
        save(window, "chat-talk")
        window.overrideUserInterfaceStyle = .dark
        try await Task.sleep(for: .seconds(1))
        save(window, "chat-dark")
    }
}
#endif

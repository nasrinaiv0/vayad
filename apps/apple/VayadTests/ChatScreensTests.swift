#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Presents the real chat sheet with made-up messages. It needs no account, sign-in or request.
@MainActor final class ChatScreensTests: XCTestCase {
    private struct Host: View {
        var body: some View {
            Color.clear.sheet(isPresented: .constant(true)) { ChatSheet(onNewInvoice: {}, onTemplates: {}) }
        }
    }

    private func save(_ window: UIWindow, _ name: String) {
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        guard let png = image.pngData() else { return XCTFail("No picture of \(name)") }
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = "vayad-chat-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    private func messageField(in view: UIView) -> UITextView? {
        if let field = view as? UITextView, field.isEditable { return field }
        for child in view.subviews {
            if let field = messageField(in: child) { return field }
        }
        return nil
    }

    private func show(_ view: some View) throws -> UIWindow {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view.fontDesign(.rounded))
        window.overrideUserInterfaceStyle = .light
        window.makeKeyAndVisible()
        return window
    }

    func testChatSheetScreens() async throws {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)))
        defer { draft.cancel() }
        // The bar that sits above the tabs.
        let home = try show(Color(.systemGroupedBackground).ignoresSafeArea().safeAreaInset(edge: .bottom) {
            AssistantComposer(onSend: { _ in }, onNewInvoice: {}, onTemplates: {})
        })
        try await Task.sleep(for: .seconds(1))
        save(home, "bar")
        home.isHidden = true

        let window = try show(Host().environment(draft))
        defer { window.isHidden = true }
        try await Task.sleep(for: .seconds(2))
        save(window, "empty")

        // Return adds a line and sends nothing.
        let field = try XCTUnwrap(messageField(in: window))
        XCTAssertTrue(field.becomeFirstResponder())
        let oneLine = field.bounds.height
        field.insertText("Create an invoice")
        field.insertText("\n")
        field.insertText("for River Lane")
        try await Task.sleep(for: .seconds(1))
        XCTAssertEqual(field.text, "Create an invoice\nfor River Lane")
        XCTAssertTrue(draft.chats.history.isEmpty, "Only the Send button sends")
        save(window, "typing")
        // SwiftUI may replace the field while it takes focus, so measure the one on screen now.
        let grown = try XCTUnwrap(messageField(in: window))
        XCTAssertGreaterThan(grown.bounds.height, oneLine, """
            The field grows with its text (same field: \(grown === field), content: \(grown.contentSize.height), \
            line limit: \(grown.textContainer.maximumNumberOfLines), scrolls: \(grown.isScrollEnabled))
            """)

        for _ in 0..<60 where grown.hasText { grown.deleteBackward() }
        XCTAssertFalse(grown.hasText)
        grown.resignFirstResponder()
        draft.chats.send("Create an invoice\nfor River Lane")
        draft.chats.send("Show me the templates")
        try await Task.sleep(for: .seconds(1))
        save(window, "talk")
        window.overrideUserInterfaceStyle = .dark
        try await Task.sleep(for: .seconds(1))
        save(window, "dark")
    }
}
#endif

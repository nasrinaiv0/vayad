import XCTest
@testable import Vayad

/// The fixed replies. Some Macs have Apple's model and some do not, so these tests never ask it.
@MainActor final class ChatStoreTests: XCTestCase {
    func testOnlyTextStartsAChatAndLinesAreKept() {
        let chats = ChatStore(reader: nil)
        chats.send(" \n ")
        XCTAssertTrue(chats.history.isEmpty)
        chats.send("Create an invoice\nfor River Lane")
        XCTAssertEqual(chats.current.messages.map(\.author), [.person, .aries])
        XCTAssertEqual(chats.current.messages[0].text, "Create an invoice\nfor River Lane")
        XCTAssertEqual(chats.current.messages[1].action, .newInvoice)
        XCTAssertEqual(chats.current.title, "Create an invoice for River Lane")
    }

    func testNewChatHistoryAndDelete() {
        let chats = ChatStore(reader: nil)
        chats.send("First")
        let first = chats.current.id
        chats.startNew()
        XCTAssertTrue(chats.current.messages.isEmpty)
        chats.send("Second")
        XCTAssertEqual(chats.history.map(\.title), ["Second", "First"])
        chats.open(first)
        chats.send("Again")
        XCTAssertEqual(chats.history.map(\.id).first, first)
        XCTAssertEqual(chats.history.count, 2)
        chats.delete(first)
        XCTAssertTrue(chats.current.messages.isEmpty)
        XCTAssertEqual(chats.history.map(\.title), ["Second"])
    }

    func testChatsStayWithinTheirLimits() {
        let chats = ChatStore(reader: nil)
        for index in 0..<(ChatStore.chatLimit + 3) { chats.startNew(); chats.send("Chat \(index)") }
        XCTAssertEqual(chats.history.count, ChatStore.chatLimit)
        for _ in 0..<ChatStore.messageLimit { chats.send("More") }
        XCTAssertEqual(chats.current.messages.count, ChatStore.messageLimit)
    }
}

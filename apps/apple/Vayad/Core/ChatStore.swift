import Foundation
import Observation

struct ChatMessage: Identifiable, Equatable {
    enum Author { case person, aries }
    enum Action { case newInvoice, browseTemplates }
    let id = UUID()
    let author: Author
    let text: String
    var action: Action?
}

struct Chat: Identifiable, Equatable {
    let id = UUID()
    var messages: [ChatMessage] = []

    /// The first thing the person wrote, on one line.
    var title: String {
        let first = messages.first { $0.author == .person }?.text ?? ""
        let line = first.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return line.isEmpty ? "New chat" : String(line.prefix(48))
    }
}

/// Chats belong to the signed-in account and stay in memory, like the draft. Signing out ends both.
/// Aries is offline and rule-based here: it proposes a next step, and nothing is issued or sent.
@MainActor @Observable
final class ChatStore {
    static let chatLimit = 20
    static let messageLimit = 60
    /// Chats with something in them, newest first.
    private(set) var history: [Chat] = []
    private(set) var current = Chat()

    func send(_ text: String) {
        let prompt = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        current.messages.append(ChatMessage(author: .person, text: prompt))
        current.messages.append(Self.reply(to: prompt))
        current.messages = Array(current.messages.suffix(Self.messageLimit))
        history.removeAll { $0.id == current.id }
        history.insert(current, at: 0)
        history = Array(history.prefix(Self.chatLimit))
    }

    func startNew() { current = Chat() }

    func open(_ id: Chat.ID) {
        if let chat = history.first(where: { $0.id == id }) { current = chat }
    }

    func delete(_ id: Chat.ID) {
        history.removeAll { $0.id == id }
        if current.id == id { startNew() }
    }

    static func reply(to prompt: String) -> ChatMessage {
        func mentions(_ word: String) -> Bool { prompt.localizedCaseInsensitiveContains(word) }
        if mentions("template") || mentions("design") || mentions("background") {
            return ChatMessage(author: .aries, text: "You can browse the templates here. I can't make new designs in this app yet.",
                               action: .browseTemplates)
        }
        if mentions("invoice") {
            return ChatMessage(author: .aries, text: "I can start a draft for you to review. Totals are calculated by the Vayad service.",
                               action: .newInvoice)
        }
        return ChatMessage(author: .aries, text: "I can't answer that offline yet. Try \u{201C}Create an invoice\u{201D}.")
    }
}

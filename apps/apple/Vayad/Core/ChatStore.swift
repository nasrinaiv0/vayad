import Foundation
import Observation

struct ChatMessage: Identifiable, Equatable {
    enum Author { case person, aries }
    enum Action: Equatable { case newInvoice, browseTemplates, reviewInvoice(InvoiceIdea) }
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
/// Aries works on this device: Apple's model can read a billing sentence, and fixed rules answer everything else.
/// It proposes a next step, and nothing is issued or sent.
@MainActor @Observable
final class ChatStore {
    static let chatLimit = 20
    static let messageLimit = 60
    /// Chats with something in them, newest first.
    private(set) var history: [Chat] = []
    private(set) var current = Chat()

    private struct Question { let id = UUID(); let chat: Chat.ID; let prompt: String }
    private var waiting: Question?
    private let reader: (any InvoiceReading)?
    private let patience: Duration

    init(reader: (any InvoiceReading)? = DeviceReader.shared, patience: Duration = .seconds(20)) {
        self.reader = reader
        self.patience = patience
    }

    /// The model is reading the last message.
    var reading: Bool { waiting != nil }
    var readsSentences: Bool { reader?.isReady == true }

    func send(_ text: String) {
        let prompt = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        settle()
        add(ChatMessage(author: .person, text: prompt), to: current.id)
        guard let reader, Self.isBilling(prompt), prompt.count <= 1000, reader.isReady else {
            add(Self.reply(to: prompt), to: current.id)
            return
        }
        let question = Question(chat: current.id, prompt: prompt)
        waiting = question
        Task {
            let idea = (try? await reader.read(prompt)).flatMap { InvoiceIdea.grounded($0, in: prompt) }
            guard waiting?.id == question.id else { return }
            settle(idea.map { ChatMessage(author: .aries, text: $0.summary, action: .reviewInvoice($0)) })
        }
        Task {
            try? await Task.sleep(for: patience)
            if waiting?.id == question.id { settle() }
        }
    }

    /// Answers the waiting message in its own chat. Without a reading, the fixed reply is the answer.
    private func settle(_ answer: ChatMessage? = nil) {
        guard let question = waiting else { return }
        waiting = nil
        add(answer ?? Self.reply(to: question.prompt), to: question.chat)
    }

    private func add(_ message: ChatMessage, to id: Chat.ID) {
        guard var chat = current.id == id ? current : history.first(where: { $0.id == id }) else { return }
        chat.messages = Array((chat.messages + [message]).suffix(Self.messageLimit))
        if current.id == id { current = chat }
        history.removeAll { $0.id == id }
        history.insert(chat, at: 0)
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

    /// "Invoice Maria 3 hours of design" is billing. "Design an invoice" asks for a template.
    static func isBilling(_ prompt: String) -> Bool {
        let bills = prompt.range(of: #"\b(?:invoice|bill|charge)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        let looks = prompt.range(of: #"\b(?:template|design|background)"#, options: [.regularExpression, .caseInsensitive]) != nil
        return bills && (!looks || prompt.contains(where: \.isNumber))
    }

    static func reply(to prompt: String) -> ChatMessage {
        func mentions(_ word: String) -> Bool { prompt.localizedCaseInsensitiveContains(word) }
        if !isBilling(prompt) && (mentions("template") || mentions("design") || mentions("background")) {
            return ChatMessage(author: .aries, text: "You can browse the templates here. I can't make new designs in this app yet.",
                               action: .browseTemplates)
        }
        if isBilling(prompt) || mentions("invoice") {
            return ChatMessage(author: .aries, text: "I can start a draft for you to review. Totals are calculated by the Vayad service.",
                               action: .newInvoice)
        }
        return ChatMessage(author: .aries, text: "I can't answer that offline yet. Try \u{201C}Create an invoice\u{201D}.")
    }
}

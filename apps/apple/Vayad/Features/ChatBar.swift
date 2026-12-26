import SwiftUI

/// Where the person writes in a chat. Each chat keeps its own unfinished message, also while the sheet is closed.
struct ChatBar: View {
    let chats: ChatStore
    let isDesign: Bool
    let send: (String) -> Void

    var body: some View {
        MessageBar(text: words, prompt: isDesign ? "Colors, mood or changes" : "Ask Aries…",
                   limit: isDesign ? AriesRequest.longestLook : ChatQuestion.questionLimit,
                   stop: chats.work == nil ? nil : { chats.stop() }, onSend: send) { EmptyView() }
            .frame(maxWidth: ChatMessages.widest)
    }

    private var words: Binding<String> {
        let id = chats.current.id
        return Binding(get: { chats.unsent[id] ?? "" }, set: { chats.unsent[id] = $0.isEmpty ? nil : $0 })
    }
}

/// One quiet line under or over something in a chat.
struct SmallPrint: View {
    private let words: Text

    init(_ words: LocalizedStringKey) { self.words = Text(words) }
    init(verbatim words: String) { self.words = Text(verbatim: words) }

    var body: some View {
        words.vayadFont(.footnote).foregroundStyle(Look.muted).fixedSize(horizontal: false, vertical: true)
    }
}

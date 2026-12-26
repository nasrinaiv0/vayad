import SwiftUI

/// Every chat kept on this device, newest first.
struct ChatList: View {
    let chats: ChatStore
    let ask: (ChatAsk) -> Void
    /// The chosen chat is open. The list goes away.
    let done: () -> Void
    @State private var search = ""

    private var found: [Chat] { chats.history.filter { $0.matches(search) } }

    var body: some View {
        Group {
            if chats.history.isEmpty {
                EmptyState("No chats yet", text: "Your chats with Aries stay on this device and show up here.")
                    .frame(maxWidth: .infinity, maxHeight: .infinity).background(Look.canvas)
            } else {
                list.searchable(text: $search, prompt: "Search chats")
            }
        }
        .innerPage("Chat history")
    }

    private var list: some View {
        SettingsForm {
            SettingsGroup(note: "Chats stay on this device until you delete them or sign out.") {
                ForEach(found) { chat in row(chat) }
                if found.isEmpty { SettingsText("No chat has these words.") }
            }
            SettingsGroup {
                Button("Delete all chats", role: .destructive) { ask(.deleteAll) }
                    .vayadFont(.body).foregroundStyle(Look.late).frame(minHeight: Look.control)
            }
        }
    }

    private func row(_ chat: Chat) -> some View {
        HStack(spacing: 4) {
            Button {
                chats.open(chat.id)
                done()
            } label: {
                ChatRow(chat: chat, isOpen: chat.id == chats.current.id).frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Menu { choices(chat) } label: {
                VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(minWidth: Look.control, minHeight: Look.control).contentShape(Rectangle())
            }
            .menuStyle(.button).buttonStyle(.plain)
            .accessibilityLabel(Text("More for \(chat.title)"))
        }
        .swipeActions {
            Button { ask(.delete(chat)) } label: { Label("Delete", systemSized: .trash) }.tint(Look.late)
            Button { ask(.rename(chat)) } label: { Label("Rename", systemSized: .pencil) }.tint(Look.muted)
        }
        .contextMenu { choices(chat) }
    }

    @ViewBuilder private func choices(_ chat: Chat) -> some View {
        Button { ask(.rename(chat)) } label: { Label("Rename", systemSized: .pencil) }
        Button(role: .destructive) { ask(.delete(chat)) } label: { Label("Delete", systemSized: .trash) }
    }
}

private struct ChatRow: View {
    let chat: Chat
    let isOpen: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: chat.title).vayadFont(.body, isOpen ? .bold : .semibold).foregroundStyle(Look.ink).lineLimit(2)
            Group {
                if chat.mode == .design { Text("Design, \(chat.when())") } else { Text(verbatim: chat.when()) }
            }
            .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .padding(.vertical, 6)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isOpen ? .isSelected : [])
    }
}

/// A question about the chats themselves.
enum ChatAsk: Equatable {
    case rename(Chat), delete(Chat), deleteAll
}

/// A new name for a chat, or whether to delete it.
struct ChatQuestions: ViewModifier {
    let chats: ChatStore
    @Binding var question: ChatAsk?
    @Binding var name: String

    func body(content: Content) -> some View {
        content
            .alert("Rename chat", isPresented: shows { if case .rename = $0 { true } else { false } }, presenting: question) { asked in
                TextField("Name", text: $name)
                Button("Save name") { if case .rename(let chat) = asked { chats.rename(chat.id, to: name) } }
                Button("Cancel", role: .cancel) {}
            }
            .alert("Delete this chat?", isPresented: shows { if case .delete = $0 { true } else { false } }, presenting: question) { asked in
                Button("Keep chat", role: .cancel) {}
                Button("Delete chat", role: .destructive) { if case .delete(let chat) = asked { chats.delete(chat.id) } }
            } message: { asked in
                if case .delete(let chat) = asked { Text("“\(chat.title)” is removed from this device. You can’t undo this.") }
            }
            .alert("Delete all chats?", isPresented: shows { $0 == .deleteAll }) {
                Button("Keep chats", role: .cancel) {}
                Button("Delete all", role: .destructive) { chats.deleteAll() }
            } message: { Text("Every chat on this device is removed. You can’t undo this.") }
    }

    private func shows(_ isThis: @escaping (ChatAsk) -> Bool) -> Binding<Bool> {
        Binding(get: { question.map(isThis) ?? false }, set: { if !$0 { question = nil } })
    }
}

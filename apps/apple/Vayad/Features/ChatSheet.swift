import SwiftUI

/// The conversation with Aries, in a full-height system sheet. SwiftUI keeps the message bar above the
/// keyboard and shortens the conversation to fit, so nothing here measures the keyboard.
struct ChatSheet: View {
    var onNewInvoice: () -> Void
    var onTemplates: () -> Void
    var onReview: (InvoiceIdea) -> Void = { _ in }
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var showHistory = false
    @State private var confirmDelete = false
    private var chats: ChatStore { draft.chats }

    var body: some View {
        NavigationStack {
            conversation
                .safeAreaInset(edge: .bottom) {
                    MessageBar(text: $text, prompt: "Message Aries…") { chats.send($0) } accessory: { EmptyView() }
                }
                .navigationTitle(chats.current.title)
                #if os(iOS)
                .navigationBarTitleDisplayMode(.inline)
                #endif
                .toolbar { toolbar }
                .navigationDestination(isPresented: $showHistory) { ChatHistory(chats: chats) { showHistory = false } }
        }
        .confirmationDialog("Delete this chat?", isPresented: $confirmDelete, titleVisibility: .visible) {
            Button("Delete chat", role: .destructive) { chats.delete(chats.current.id) }
        }
        .presentationDetents([.large])
        .modifier(LargeSheet())
        .presentationDragIndicator(.visible)
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Menu {
                Button("New invoice", systemImage: "doc.badge.plus", action: onNewInvoice)
                Button("Browse templates", systemImage: "square.stack", action: onTemplates)
                if !chats.current.messages.isEmpty {
                    Button("Delete this chat", systemImage: "trash", role: .destructive) { confirmDelete = true }
                }
                Divider()
                Button("Close chat", systemImage: "xmark") { dismiss() }
            } label: { Label("Menu", systemImage: "line.3.horizontal") }
        }
        ToolbarItemGroup(placement: .primaryAction) {
            Button { text = ""; chats.startNew() } label: { Label("New chat", systemImage: "square.and.pencil") }
                .disabled(chats.current.messages.isEmpty && text.isEmpty)
            Button { showHistory = true } label: { Label("Chat history", systemImage: "clock.arrow.circlepath") }
        }
    }

    @ViewBuilder private var conversation: some View {
        if chats.current.messages.isEmpty {
            ContentUnavailableView {
                Label { Text("What are you billing for?") } icon: {
                    Image("VayadFox").resizable().scaledToFit().frame(width: 96, height: 96)
                }
            } description: { Text(chats.readsSentences ? "Try “Invoice Maria 3 hours of design at 1,500, due in 14 days”. Your words stay on this device." :
                        "Aries works offline here. It can start a draft or open your templates.") }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            ScrollView {
                LazyVStack(spacing: 12) {
                    ForEach(chats.current.messages) { message in
                        MessageBubble(message: message) { action in
                            switch action {
                            case .newInvoice: onNewInvoice()
                            case .browseTemplates: onTemplates()
                            case .reviewInvoice(let idea): onReview(idea)
                            }
                        }
                    }
                    if chats.reading {
                        HStack(spacing: 10) { ProgressView(); Text("Reading on this device…").foregroundStyle(.secondary) }
                            .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                            .accessibilityElement(children: .combine)
                    }
                }
                .padding(16)
            }
            .defaultScrollAnchor(.bottom)
            .scrollDismissesKeyboard(.interactively)
            .id(chats.current.id)
        }
    }
}

/// iPad and Mac open sheets as a small form. A page gives the conversation room.
private struct LargeSheet: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macOS 15.0, *) { content.presentationSizing(.page) } else { content }
    }
}

private struct MessageBubble: View {
    let message: ChatMessage
    let onAction: (ChatMessage.Action) -> Void
    private var mine: Bool { message.author == .person }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(message.text).textSelection(.enabled)
                .accessibilityLabel((mine ? "You: " : "Aries: ") + message.text)
            if let action = message.action {
                Button(action.label) { onAction(action) }
                    .buttonStyle(VayadActionStyle(primary: true))
            }
        }
        .foregroundStyle(mine ? Color.black : Color.primary)
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(mine ? AnyShapeStyle(Color("AccentColor")) : AnyShapeStyle(.fill.tertiary),
                    in: RoundedRectangle(cornerRadius: 20, style: .continuous))
        .frame(maxWidth: 560, alignment: mine ? .trailing : .leading)
        .frame(maxWidth: .infinity, alignment: mine ? .trailing : .leading)
        .padding(mine ? .leading : .trailing, 36)
    }
}

private extension ChatMessage.Action {
    var label: String {
        switch self {
        case .newInvoice: "New invoice"
        case .browseTemplates: "Browse templates"
        case .reviewInvoice: "Review invoice"
        }
    }
}

private struct ChatHistory: View {
    let chats: ChatStore
    let onOpen: () -> Void

    var body: some View {
        List {
            ForEach(chats.history) { chat in
                Button { chats.open(chat.id); onOpen() } label: {
                    Text(chat.title).lineLimit(1).frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .onDelete { offsets in
                for id in offsets.map({ chats.history[$0].id }) { chats.delete(id) }
            }
        }
        .overlay {
            if chats.history.isEmpty {
                ContentUnavailableView("No chats yet", systemImage: "bubble.left.and.bubble.right",
                                       description: Text("Chats stay on this device until you sign out."))
            }
        }
        .navigationTitle("Chat history")
    }
}

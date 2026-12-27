import SwiftUI

/// The conversation with Aries, in a full-height system sheet. SwiftUI keeps the message bar above the keyboard and
/// shortens the conversation to fit, so nothing here measures the keyboard.
struct ChatSheet: View {
    /// The chat leads somewhere else. Whoever shows this sheet closes it first.
    let leave: (ChatStep) -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var sheet: Sheet?
    @State private var question: ChatAsk?
    @State private var name = ""
    @State private var showsHistory = false
    @State private var showsPlans = false

    private enum Sheet: Identifiable {
        case terms, consent, report(AnswerReport.Feature, String)
        var id: String {
            switch self {
            case .terms: "terms"
            case .consent: "consent"
            case .report: "report"
            }
        }
    }

    init(leave: @escaping (ChatStep) -> Void) { self.leave = leave }

    private var chats: ChatStore { draft.chats }
    private var chat: Chat { chats.current }
    private var reach: ChatReach { draft.chatReach }

    var body: some View {
        NavigationStack {
            conversation
                .background(Look.canvas)
                .safeAreaInset(edge: .bottom) {
                    ChatBar(chats: chats, isDesign: isDesign) { chats.send($0, with: reach) }
                }
                .sheetTitle(Text(verbatim: chat.title))
                .toolbar { toolbar }
                .navigationDestination(isPresented: $showsHistory) {
                    ChatList(chats: chats, ask: ask) { showsHistory = false }
                }
                .navigationDestination(isPresented: $showsPlans) { PlanView() }
        }
        .modifier(ChatQuestions(chats: chats, question: $question, name: $name))
        .sheet(item: $sheet) { screen(for: $0).modifier(AppLockPrivacyCover()) }
        .task(id: account.premium) { await chats.meetClients(of: account) }
        .presentationDetents([.large])
        .modifier(LargeSheet())
        .presentationDragIndicator(.visible)
    }

    /// Without the design service a design chat is an ordinary one.
    private var isDesign: Bool { chat.mode == .design && reach.draw != nil }

    @ViewBuilder private var conversation: some View {
        if chat.messages.isEmpty {
            ChatWelcome(isDesign: isDesign, canDesign: reach.draw != nil, hasAI: reach.ask != nil, act: act)
        } else {
            ChatMessages(chats: chats, reach: reach, canReport: account.grant != nil, act: act).id(chat.id)
        }
    }

    // MARK: The bar on top

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .navigation) {
            Menu { menu } label: { Label("Menu", systemSized: .menu) }.tint(Look.ink)
            Button { dismiss() } label: { Label("Close chat", systemSized: .close) }.tint(Look.ink)
                .keyboardShortcut(.cancelAction)
        }
        ToolbarItemGroup(placement: .primaryAction) {
            Button(action: startAgain) { Label("New chat", systemSized: .compose) }.tint(Look.ink)
                .disabled(chat.messages.isEmpty && chat.mode == .general)
            Button { showsHistory = true } label: { Label("Chat history", systemSized: .history) }.tint(Look.ink)
        }
    }

    @ViewBuilder private var menu: some View {
        Button { leave(.newInvoice) } label: { Label("New invoice", systemSized: .invoice) }
        Button { sheet = .terms } label: { Label("Terms and policies", systemSized: .terms) }
        if reach.draw != nil {
            Button { act(.startDesign) } label: { Label("Design a template", systemSized: .palette) }
        }
        Button { leave(.page(.templates)) } label: { Label("Browse templates", systemSized: .grid) }
        if reach.ask != nil {
            Toggle(isOn: answersWithAI) { Label("AI answers", systemSized: .aries) }
        }
        if !chat.messages.isEmpty {
            Section {
                Button { ask(.rename(chat)) } label: { Label("Rename this chat", systemSized: .pencil) }
                Button(role: .destructive) { ask(.delete(chat)) } label: { Label("Delete this chat", systemSized: .trash) }
            }
        }
    }

    /// Turning it on asks the question first. Turning it off works at once.
    private var answersWithAI: Binding<Bool> {
        Binding(get: { chats.allowsAI(reach) }, set: { on in
            if on { sheet = .consent } else { chats.refuseAI(reach) }
        })
    }

    /// A new chat of the same kind. From an empty design chat it goes back to an ordinary one.
    private func startAgain() { chats.startNew(chat.messages.isEmpty ? .general : chat.mode) }

    private func ask(_ next: ChatAsk) {
        if case .rename(let chat) = next { name = chat.title }
        question = next
    }

    // MARK: What the conversation asks for

    private func act(_ wish: ChatAct) {
        switch wish {
        case .say(let words): chats.send(words, with: reach)
        case .writeTerms: sheet = .terms
        case .startDesign: chats.startNew(.design)
        case .leave(let step): leave(step)
        case .design(let look): chats.design(look, with: reach)
        case .choose(let index, let message): chats.choose(index, in: message)
        case .again: chats.askAgain(with: reach)
        case .askAI: chats.askAboutAI()
        case .allowAI: chats.allowAI(with: reach)
        case .notNow: chats.notNow(with: reach)
        case .allowDesigns: chats.allowDesigns(with: reach)
        case .noDesigns: chats.keepDesignsHere()
        case .report(let feature, let words): sheet = .report(feature, words)
        case .plans: showsPlans = true
        }
    }

    @ViewBuilder private func screen(for sheet: Sheet) -> some View {
        switch sheet {
        case .terms:
            TermsSheet(text: draft.fields.policies, business: draft.profile.profile?.category ?? .other) { words in
                self.sheet = nil
                leave(.terms(words))
            }
        case .consent:
            ConsentSheet {
                self.sheet = nil
                chats.allowAI(with: reach)
            }
        case .report(let feature, let words):
            if let grant = account.grant { ReportSheet(feature: feature, answer: words, grant: grant) }
        }
    }
}

/// What a person can do inside a conversation.
enum ChatAct {
    case say(String), writeTerms, startDesign
    case leave(ChatStep)
    case design(String), choose(Int, in: ChatMessage.ID)
    case again, askAI, allowAI, notNow, allowDesigns, noDesigns
    case report(AnswerReport.Feature, String), plans
}

/// The question about AI, asked from the menu.
private struct ConsentSheet: View {
    let allow: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            SettingsForm {
                SettingsGroup { AiConsentQuestion(allow: allow) { dismiss() } }
            }
            .sheetTitle(Text("Let Aries AI answer?"))
            .sheetClose { dismiss() }
        }
        .presentationDetents([.medium, .large])
    }
}

/// iPad and Mac open sheets as a small form. A page gives the conversation room.
private struct LargeSheet: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOS 18.0, macOS 15.0, *) { content.presentationSizing(.page) } else { content }
    }
}

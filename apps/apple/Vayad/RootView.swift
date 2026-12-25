import SwiftUI

enum AppTab: String, CaseIterable, Identifiable {
    case home, invoices, templates, automation, clients
    var id: Self { self }
    var title: String { rawValue.capitalized }
    /// Native SF Symbols mirroring the web dock: house, two cards, stack, workflow, people.
    var symbol: String {
        switch self {
        case .home: "house.fill"
        case .invoices: "doc.on.doc.fill"
        case .templates: "square.stack.fill"
        case .automation: "point.3.connected.trianglepath.dotted"
        case .clients: "person.2.fill"
        }
    }
}

/// Five native tabs on every device: bottom tab bar on iPhone, floating tabs on iPad,
/// window tabs on Mac. No sidebar, matching the approved five-destination contract.
struct RootView: View {
    @State private var tab: AppTab = .home
    @State private var selections: [AppTab: Int] = [:]
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// One sheet at a time. Changing it closes the open one and shows the next.
    private enum Sheet: String, Identifiable {
        case setup, chat, settings, account, editor, notices
        var id: Self { self }
    }
    @State private var sheet: Sheet?
    @State private var clientSearch = ""
    @State private var opensClient = false
    /// Waits for the chat to close, because a question can't appear while a sheet is leaving.
    @State private var waiting: InvoiceIdea?
    @State private var replacement: InvoiceIdea?
    private let router = AppRouter.shared
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account

    var body: some View {
        TabView(selection: $tab) {
            ForEach(AppTab.allCases) { item in
                NavigationStack {
                    screen(for: item)
                        .toolbar { toolbar }
                        .safeAreaInset(edge: .bottom) {
                            if account.premium {
                                AssistantComposer(onSend: { draft.chats.send($0); sheet = .chat },
                                                  onNewInvoice: { sheet = .editor }, onTemplates: { tab = .templates })
                            }
                        }
                }
                .tabItem { tabLabel(for: item) }
                .tag(item)
            }
        }
        .onAppear {
            let routed = go()
            if !account.setupOffered {
                account.setupOffered = true
                if !routed { sheet = .setup }
            }
        }
        .onChange(of: router.pending) { go() }
        .sheet(item: $sheet, onDismiss: { replacement = waiting; waiting = nil }) { sheet in
            screen(for: sheet).modifier(AppLockPrivacyCover())
        }
        .alert("Replace the current draft?", isPresented: Binding(get: { replacement != nil }, set: { if !$0 { replacement = nil } }),
               presenting: replacement) { idea in
            Button("Keep my draft", role: .cancel) {}
            Button("Replace", role: .destructive) { draft.fill(idea); sheet = .editor }
        } message: { _ in Text("You have an open draft. Replacing it can't be undone.") }
        .sensoryFeedback(.selection, trigger: tab)
        .onChange(of: tab) { _, selected in
            if !reduceMotion { selections[selected, default: 0] += 1 }
        }
    }

    // Keep native tab art and selection behavior. Only the newly selected symbol receives a pulse.
    @ViewBuilder private func tabLabel(for item: AppTab) -> some View {
        let label = Label(item.title, systemImage: item.symbol)
        let event = selections[item, default: 0]
        switch item {
        case .invoices:
            label.symbolEffect(.bounce.byLayer, value: event)
        case .automation:
            label.symbolEffect(.variableColor.iterative, options: .nonRepeating, value: event)
        case .templates:
            #if compiler(>=6.0)
            if #available(iOS 18.0, macOS 15.0, *) {
                label.symbolEffect(.wiggle.byLayer, value: event)
            } else {
                label.symbolEffect(.bounce.down.byLayer, value: event)
            }
            #else
            label.symbolEffect(.bounce.down.byLayer, value: event)
            #endif
        case .home, .clients:
            label.symbolEffect(.bounce.wholeSymbol, value: event)
        }
    }

    @ViewBuilder private func screen(for sheet: Sheet) -> some View {
        switch sheet {
        case .setup: SetupView { self.sheet = .editor }.scrollIndicators(.hidden, axes:.vertical)
        case .chat:
            ChatSheet(onNewInvoice: { self.sheet = .editor }, onTemplates: { self.sheet = nil; tab = .templates }, onReview: review)
        case .settings: NavigationStack { SettingsView() }
        case .account: AccountSheet()
        case .editor: NavigationStack { EditorView() }
        case .notices: NavigationStack { NoticesView(notices: account.notices, retry: account.refreshNotices) }
        }
    }

    /// Aries only fills an empty form. An open draft is replaced after a yes.
    private func review(_ idea: InvoiceIdea) {
        if draft.isBlank {
            draft.fill(idea)
            sheet = .editor
        } else {
            waiting = idea
            sheet = nil
        }
    }

    /// A widget or Siri asked for a place. The account is open by the time this view exists.
    @discardableResult private func go() -> Bool {
        guard let route = router.take() else { return false }
        switch route {
        case .newInvoice: sheet = .editor
        case .owed:
            sheet = nil
            tab = .home
        case .client(let name):
            sheet = nil
            tab = .clients
            clientSearch = name
            opensClient = true
        }
        return true
    }

    @ViewBuilder private func screen(for item: AppTab) -> some View {
        switch item {
        case .home: HomeView(onNewInvoice: { sheet = .editor }, onSetup:{ sheet = .setup })
        case .invoices: InvoicesView(onNewInvoice: { sheet = .editor })
        case .templates: TemplatesView(onOpenDraft: { sheet = .editor })
        case .automation:
            if account.premium { ReminderPreviewView() }
            else {
                ContentUnavailableView {
                    Label("Automation", systemImage:"calendar.badge.clock")
                } description: {
                    Text("Premium includes recurring invoices and reminders.")
                } actions: {
                    NavigationLink("Compare plans") { PlanView() }.tint(Color.primary)
                }
            }
        case .clients: ClientsView(query: $clientSearch, opensMatch: $opensClient)
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Button { sheet = .account } label: { Label("Your account", systemImage: "person.crop.circle.fill").symbolRenderingMode(.hierarchical) }
        }
        ToolbarItemGroup(placement: .primaryAction) {
            NoticesButton(news: account.notices.news) { sheet = .notices }
            #if os(iOS)
            Button { sheet = .settings } label: { Label("Settings", systemImage: "gearshape.fill").symbolRenderingMode(.hierarchical) }
            #endif
        }
    }
}

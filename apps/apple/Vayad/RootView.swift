import SwiftUI

enum AppTab: String, CaseIterable, Identifiable {
    case home, invoices, templates, automation, clients
    var id: Self { self }
    var title: String { rawValue.capitalized }
    /// How far a page scrolls before its own title is gone. Two of them have Apple's large title, which goes at once.
    var titleLeavesAfter: CGFloat { self == .invoices || self == .templates ? 4 : 40 }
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
    @State private var welcome = Welcome()
    /// The pages whose title has moved into the bar.
    @State private var scrolled = Set<AppTab>()
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.scenePhase) private var phase
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    /// One sheet at a time. Changing it closes the open one and shows the next.
    private enum Sheet: String, Identifiable {
        case setup, chat, settings, account, editor, notices
        var id: Self { self }
    }
    @State private var sheet: Sheet?
    @State private var start: DraftStart?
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
                        .watchesScroll(after: item.titleLeavesAfter) { isPast in title(of: item, isInBar: isPast) }
                        .toolbar { header(for: item) }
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
                if !routed, let person = account.grant?.user.id, !SetupRecord().isDone(person) { sheet = .setup }
            }
        }
        .onChange(of: router.pending) { go() }
        .task(id: phase) { if phase == .active { await welcome.keepTime() } }
        .task { await greet() }
        // The business's logo stands in the header, and Aries has to know what the service can do.
        .task(id: account.premium) { await draft.follow(premium: account.premium, service: account.service) }
        .onChange(of: sheet) { closed, next in
            // The name can have changed there.
            guard next == nil, closed == .account || closed == .settings else { return }
            Task { await greet() }
        }
        .startsDraft($start) { sheet = .editor }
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
        case .home:
            HomeView(onNewInvoice: { sheet = .editor }, onSetup: { sheet = .setup }, onOpen: { tab = $0 },
                     onOpenDraft: { start = .saved($0) }, onNotices: { sheet = .notices })
        case .invoices: InvoicesView(onNewInvoice: { sheet = .editor })
        case .templates: TemplatesView(onOpenDraft: { sheet = .editor })
        case .automation: ReminderPreviewView()
        case .clients: ClientsView(query: $clientSearch, opensMatch: $opensClient)
        }
    }

    private func header(for item: AppTab) -> MainHeader {
        let own = draft.profile.profile?.logo ?? ""
        return MainHeader(
            welcome: welcome, today: account.notices.today, news: account.notices.news,
            face: AccountFace(welcome: welcome, logo: own.isEmpty ? draft.logo?.dataURL ?? "" : own, isSynced: account.premium),
            isPremium: account.premium, isSmall: isSmall(item), open: open)
    }

    /// On a phone the title of the page takes the greeting's place. Before iOS 18 nothing says when a page scrolls, so
    /// there only Home greets.
    private func isSmall(_ item: AppTab) -> Bool {
        guard width != .regular else { return false }
        if #available(iOS 18.0, macOS 15.0, *) { return scrolled.contains(item) }
        return item != .home
    }

    private func open(_ place: HeaderPlace) {
        switch place {
        case .account: sheet = .account
        case .search: break
        case .notifications: sheet = .notices
        case .settings: sheet = .settings
        }
    }

    private func title(of item: AppTab, isInBar: Bool) {
        if isInBar { scrolled.insert(item) } else { scrolled.remove(item) }
    }

    private func greet() async {
        guard let grant = account.grant else { return }
        await welcome.meet(account.service, grant)
    }
}

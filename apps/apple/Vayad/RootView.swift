import SwiftUI

/// The five places of Vayad, in the order of the web and Android app.
enum AppTab: String, CaseIterable, Identifiable {
    case home, invoices, templates, automation, clients
    var id: Self { self }

    var title: LocalizedStringKey {
        switch self {
        case .home: "Home"
        case .invoices: "Invoices"
        case .templates: "Templates"
        case .automation: "Automation"
        case .clients: "Clients"
        }
    }

    var icon: VayadIcon.Name {
        switch self {
        case .home: .home
        case .invoices: .invoices
        case .templates: .templates
        case .automation: .automation
        case .clients: .clients
        }
    }

    /// How far a page scrolls before its own title is gone. Two of them have Apple's large title, which goes at once.
    var titleLeavesAfter: CGFloat { self == .invoices || self == .templates ? 4 : 40 }

    init(_ page: AnswerCard.Page) {
        self = switch page {
        case .invoices: .invoices
        case .clients: .clients
        case .templates: .templates
        case .automation: .automation
        }
    }
}

/// Five native tabs. The system can move them to the side for a vertical bar.
struct RootView: View {
    @State private var tab: AppTab = .home
    @State private var welcome = Welcome()
    @State private var release: ReleaseNotice?
    @State private var requestedNotice = false
    /// The pages whose title has moved into the bar.
    @State private var scrolled = Set<AppTab>()
    @Environment(\.horizontalSizeClass) private var width
    @Environment(\.usesVerticalBar) private var vertical
    /// How wide the window is. The greeting takes what the tools leave.
    @State private var windowWidth: CGFloat = 390
    @Environment(\.scenePhase) private var phase
    @Environment(\.weatherSky) private var weatherSky
    /// One sheet at a time. Changing it closes the open one and shows the next.
    private enum Sheet: String, Identifiable {
        case setup, chat, search, client, settings, account, editor
        var id: Self { self }
    }
    /// A page that opens inside a main page, with Back.
    private enum Page: Hashable {
        case client(UUID, name: String, isNew: Bool = false), settings(SettingsPage), notices
    }
    private struct Watching: Equatable { let can: Capabilities?, isActive: Bool }
    @State private var sheet: Sheet?
    /// What a page that has just closed did.
    @State private var told: WorkNotice?
    @State private var pages: [AppTab: Page] = [:]
    @State private var start: DraftStart?
    /// What the chat read. It fills the new invoice once that is open.
    @State private var idea: InvoiceIdea?
    /// The invoices behind an amount on Home.
    @State private var wanted: InvoiceChoice?
    @State private var clientSearch = ""
    @State private var opensClient = false
    /// Waits for the open sheet to close, because a question can't appear while a sheet is leaving.
    @State private var afterSheet: (() -> Void)?
    private let router = AppRouter.shared
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(DeviceAppLock.self) private var appLock

    var body: some View {
        TabView(selection: $tab) {
            ForEach(AppTab.allCases) { item in
                NavigationStack {
                    screen(for: item)
                        .environment(\.weatherSky, item == tab ? weatherSky : nil)
                        .workNotice(item == tab ? $told : .constant(nil))
                        .watchesScroll(after: item.titleLeavesAfter) { isPast in title(of: item, isInBar: isPast) }
                        .toolbar { header(for: item) }
                        .safeAreaInset(edge: .bottom) {
                            if account.premium {
                                AssistantComposer(onSend: { say($0) }, onNewInvoice: { begin(.blank) }, onDesign: designs,
                                                  onAddClient: { sheet = .client }, onTemplates: { show(.templates) })
                            }
                        }
                        .navigationDestination(item: page(of: item)) { screen(for: $0) }
                }
                .environment(\.horizontalSizeClass, width)
                .tint(Look.tint)
                .tabItem { Label(item.title, systemSized: item.icon) }
                .tag(item)
            }
        }
        // A wide iPad would put the tabs at the top. There Clients, the bell and the gear had no room left.
        .environment(\.horizontalSizeClass, vertical ? width : .compact)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { windowWidth = $0 }
        // The chosen tab has the colour of a link. Plain yellow could not be read on the light bar.
        .tint(Look.link)
        .onAppear {
            let routed = go()
            if !account.setupOffered {
                account.setupOffered = true
                if !routed, let person = account.grant?.user.id, !SetupRecord().isDone(person) { sheet = .setup }
            }
        }
        .onChange(of: appLock.locked ? nil : router.pending) { go() }
        .task(id: phase) { if phase == .active { await welcome.keepTime() } }
        .task { await greet() }
        .task {
            guard !requestedNotice, let grant = account.grant else { return }
            requestedNotice = true
            #if os(iOS)
            let platform: ReleaseNotice.Platform = UIDevice.current.userInterfaceIdiom == .pad ? .ipados : .ios
            #else
            let platform = ReleaseNotice.Platform.macos
            #endif
            let notice = await account.service.releaseNotice(grant, platform: platform, version: AppVersion.current.version)
            guard !Task.isCancelled, account.grant?.user.id == grant.user.id else { return }
            release = notice
        }
        // The business's logo stands in the header, and Aries has to know what the service can do.
        .task(id: account.premium) {
            await draft.follow(premium: account.premium, service: account.service)
            await draft.chats.meetClients(of: account)
        }
        // The badge of the bell also counts reminders that are ready. It knows what to ask for once the account is read.
        .task(id: Watching(can: draft.capabilities, isActive: phase == .active)) {
            if phase == .active { await account.refreshMessages(draft.capabilities) }
        }
        .onChange(of: sheet) { closed, next in
            // The name can have changed there.
            guard next == nil, closed == .account || closed == .settings else { return }
            Task { await greet() }
        }
        .startsDraft($start) {
            if let idea {
                draft.fill(idea)
                Task { await draft.lookUpClient(in: account.contacts) }
            }
            idea = nil
            sheet = .editor
        }
        .sheet(item: $sheet, onDismiss: goOn) { sheet in
            screen(for: sheet).modifier(AppLockPrivacyCover())
        }
        .sensoryFeedback(.selection, trigger: tab)
    }

    @ViewBuilder private func screen(for sheet: Sheet) -> some View {
        switch sheet {
        case .setup: SetupView { self.sheet = .editor }.scrollIndicators(.hidden, axes:.vertical)
        case .chat: ChatSheet { step in close { follow(step) } }
        case .search: SearchSheet { found in close { open(found) } }
        case .client:
            ClientEditor(card: ClientCard(), isNew: true) { change in
                if case .saved(let client) = change { pages[tab] = .client(client.id, name: client.name, isNew: true) }
            }
        case .settings: NavigationStack { SettingsView() }
        case .account: AccountSheet()
        case .editor: NavigationStack { EditorView() }
        }
    }

    /// A new invoice, or one that was kept. The open invoice is saved first, or the person is asked.
    private func begin(_ next: DraftStart, with idea: InvoiceIdea? = nil) {
        self.idea = idea
        start = next
    }

    // MARK: Aries

    private func say(_ words: String) {
        draft.chats.begin(words, with: draft.chatReach)
        sheet = .chat
    }

    /// Opens a chat that makes designs, where the service offers that.
    private var designs: (() -> Void)? {
        guard draft.chatReach.draw != nil else { return nil }
        return {
            draft.chats.startNew(.design)
            sheet = .chat
        }
    }

    private func follow(_ step: ChatStep) {
        switch step {
        case .newInvoice: begin(.blank)
        case .invoice(let idea): begin(.blank, with: idea)
        case .terms(let words):
            draft.fields.policies = words
            sheet = .editor
        case .page(let page): show(AppTab(page))
        }
    }

    private func close(then next: @escaping () -> Void) {
        guard sheet != nil else { return next() }
        afterSheet = next
        sheet = nil
    }

    private func goOn() {
        let next = afterSheet
        afterSheet = nil
        next?()
    }

    // MARK: Pages

    private func page(of item: AppTab) -> Binding<Page?> {
        Binding(get: { pages[item] }, set: { pages[item] = $0 })
    }

    @ViewBuilder private func screen(for page: Page) -> some View {
        switch page {
        case .client(let id, let name, let isNew): ClientProfileView(id: id, name: name, isNew: isNew) { told = $0 }
        case .settings(let page): SettingsDestination(page: page)
        case .notices: NoticesView(notices: account.notices, retry: checkNotices, open: follow)
        }
    }

    private func checkNotices() async {
        async let payments: Void = account.refreshNotices()
        async let messages: Void = account.refreshMessages(draft.capabilities)
        _ = await (payments, messages)
    }

    private func follow(_ step: NoticeStep) {
        switch step {
        case .page(let item): show(item)
        case .invoice: sheet = .editor
        }
    }

    /// Goes to the main page itself, not to a page that was left open inside it.
    private func show(_ item: AppTab) {
        pages[item] = nil
        tab = item
    }

    private func open(_ found: SearchResult) {
        switch found {
        case .client(let contact): pages[tab] = .client(contact.id, name: contact.name)
        case .invoice(let invoice): begin(.saved(invoice.id))
        case .setting(let match, _): pages[tab] = .settings(match.page)
        case .action(let action): open(action)
        }
    }

    private func open(_ action: SearchAction) {
        switch action {
        case .resume: sheet = .editor
        case .newInvoice: begin(.blank)
        case .invoices: show(.invoices)
        case .templates: show(.templates)
        case .clients: show(.clients)
        case .reminders: show(.automation)
        case .help: pages[tab] = .settings(.help)
        }
    }

    /// A widget or Siri asked for a place. The account is open by the time this view exists.
    @discardableResult private func go() -> Bool {
        guard let route = router.take() else { return false }
        switch route {
        // The question about the open invoice can only appear once a sheet is gone.
        case .newInvoice: close { begin(.blank) }
        case .openInvoice: sheet = .editor
        case .owed:
            sheet = nil
            show(.home)
        case .notices:
            sheet = nil
            pages[tab] = .notices
        case .templates:
            sheet = nil
            show(.templates)
        case .client(let name):
            sheet = nil
            show(.clients)
            clientSearch = name
            opensClient = true
        }
        return true
    }

    @ViewBuilder private func screen(for item: AppTab) -> some View {
        switch item {
        case .home:
            HomeView(onNewInvoice: { begin(.blank) }, onResume: { sheet = .editor }, onSetup: { sheet = .setup }, onOpen: { show($0) },
                     onOwed: { wanted = $0; show(.invoices) }, onOpenDraft: { begin(.saved($0)) }, onNotices: { pages[tab] = .notices }, release: $release)
        case .invoices: InvoicesView(wanted: $wanted, onEditor: { sheet = .editor }, onDesigns: { show(.templates) })
        case .templates: TemplatesView(onOpenDraft: { sheet = .editor }, onDesign: designs)
        case .automation: ReminderPreviewView()
        case .clients: ClientsView(query: $clientSearch, opensMatch: $opensClient)
        }
    }

    private func header(for item: AppTab) -> MainHeader {
        let own = draft.profile.profile?.logo ?? ""
        return MainHeader(
            welcome: welcome, today: account.notices.today, news: account.notices.news,
            face: AccountFace(welcome: welcome, logo: own.isEmpty ? draft.logo?.dataURL ?? "" : own, isSynced: account.premium),
            isPremium: account.premium, isSmall: isSmall(item), room: Welcome.room(onPage: windowWidth), open: open)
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
        case .search: sheet = .search
        case .notifications: pages[tab] = .notices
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

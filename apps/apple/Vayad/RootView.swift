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
    @State private var showSetup = false
    @State private var openAfterSetup = false
    @State private var showSettings = false
    @State private var showAccount = false
    @State private var showEditor = false
    @State private var showChat = false
    @State private var afterChat: ChatMessage.Action?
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
                                AssistantComposer(onSend: { draft.chats.send($0); showChat = true },
                                                  onNewInvoice: { showEditor = true }, onTemplates: { tab = .templates })
                            }
                        }
                }
                .tabItem { tabLabel(for: item) }
                .tag(item)
            }
        }
        .onAppear {
            if !account.setupOffered { account.setupOffered = true; showSetup = true }
        }
        .sheet(isPresented:$showSetup, onDismiss:{
            if openAfterSetup { openAfterSetup = false; showEditor = true }
        }) {
            SetupView { openAfterSetup = true }
                .scrollIndicators(.hidden, axes:.vertical)
                .modifier(AppLockPrivacyCover())
        }
        .sheet(isPresented: $showChat, onDismiss: {
            // One sheet at a time: the next screen opens once the chat has closed.
            switch afterChat {
            case .newInvoice: showEditor = true
            case .browseTemplates: tab = .templates
            case nil: break
            }
            afterChat = nil
        }) {
            ChatSheet(onNewInvoice: { afterChat = .newInvoice; showChat = false },
                      onTemplates: { afterChat = .browseTemplates; showChat = false })
                .modifier(AppLockPrivacyCover())
        }
        .sheet(isPresented: $showSettings) { NavigationStack { SettingsView() }.modifier(AppLockPrivacyCover()) }
        .sheet(isPresented: $showAccount) { AccountSheet().modifier(AppLockPrivacyCover()) }
        .sheet(isPresented: $showEditor) { NavigationStack { EditorView() }.modifier(AppLockPrivacyCover()) }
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

    @ViewBuilder private func screen(for item: AppTab) -> some View {
        switch item {
        case .home: HomeView(onNewInvoice: { showEditor = true }, onSetup:{ showSetup = true })
        case .invoices: InvoicesView(onNewInvoice: { showEditor = true })
        case .templates: TemplatesView(onOpenDraft: { showEditor = true })
        case .automation:
            if account.premium { ReminderPreviewView() }
            else {
                ContentUnavailableView {
                    Label("Automation", systemImage:"calendar.badge.clock")
                } description: {
                    Text("Premium includes recurring invoices and reminders.")
                } actions: {
                    NavigationLink("Compare plans") { PlanView() }
                }
            }
        case .clients: ClientsView()
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Button { showAccount = true } label: { Label("Your account", systemImage: "person.crop.circle.fill").symbolRenderingMode(.hierarchical) }
        }
        #if os(iOS)
        ToolbarItem(placement: .primaryAction) {
            Button { showSettings = true } label: { Label("Settings", systemImage: "gearshape.fill").symbolRenderingMode(.hierarchical) }
        }
        #endif
    }
}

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
    @State private var showSettings = false
    @State private var showAccount = false
    @State private var showEditor = false
    @Environment(DraftStore.self) private var draft

    var body: some View {
        TabView(selection: $tab) {
            ForEach(AppTab.allCases) { item in
                NavigationStack {
                    screen(for: item)
                        .toolbar { toolbar }
                        .safeAreaInset(edge: .bottom) {
                            AssistantComposer(onNewInvoice: { draft.reset(); showEditor = true }, onTemplates: { tab = .templates })
                        }
                }
                .tabItem { Label(item.title, systemImage: item.symbol) }
                .tag(item)
            }
        }
        .sheet(isPresented: $showSettings) { NavigationStack { SettingsView() }.modifier(AppLockPrivacyCover()) }
        .sheet(isPresented: $showAccount) { AccountSheet().modifier(AppLockPrivacyCover()) }
        .sheet(isPresented: $showEditor) { NavigationStack { EditorView() }.modifier(AppLockPrivacyCover()) }
        .sensoryFeedback(.selection, trigger: tab)
    }

    @ViewBuilder private func screen(for item: AppTab) -> some View {
        switch item {
        case .home: HomeView(onNewInvoice: { draft.reset(); showEditor = true })
        case .invoices: InvoicesView(onNewInvoice: { draft.reset(); showEditor = true })
        case .templates: TemplatesView()
        case .automation: ReminderPreviewView()
        case .clients: ClientsView()
        }
    }

    @ToolbarContentBuilder private var toolbar: some ToolbarContent {
        ToolbarItem(placement: .navigation) {
            Button { showAccount = true } label: { Label("Switch account", systemImage: "person.crop.circle") }
        }
        #if os(iOS)
        ToolbarItem(placement: .primaryAction) {
            Button { showSettings = true } label: { Label("Settings", systemImage: "gearshape") }
        }
        #endif
    }
}

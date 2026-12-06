import SwiftUI

@main
struct VayadApp: App {
    @State private var workspace = WorkspaceStore()
    @State private var draft = DraftStore()
    @AppStorage("vayad.theme") private var theme = "system"

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(workspace)
                .environment(draft)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
                .task { await workspace.load() }
        }
        #if os(macOS)
        .defaultSize(width: 1180, height: 820)
        #endif
        #if os(macOS)
        Settings {
            NavigationStack { SettingsView() }
                .frame(minWidth: 520, minHeight: 560)
                .environment(workspace)
                .environment(draft)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
        }
        #endif
    }
}

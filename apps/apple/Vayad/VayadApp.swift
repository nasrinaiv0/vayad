import SwiftUI

@main
struct VayadApp: App {
    @State private var workspace = WorkspaceStore()
    @State private var draft = DraftStore()
    @State private var appLock = DeviceAppLock()
    @AppStorage("vayad.theme") private var theme = "system"

    var body: some Scene {
        WindowGroup {
            ProtectedAppScene {
                RootView().task { await workspace.load() }
            }
                .fontDesign(.rounded)
                .environment(appLock)
                .environment(workspace)
                .environment(draft)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
        }
        #if os(macOS)
        .defaultSize(width: 1180, height: 820)
        #endif
        #if os(macOS)
        Settings {
            ProtectedAppScene { NavigationStack { SettingsView() } }
                .fontDesign(.rounded)
                .frame(minWidth: 520, minHeight: 560)
                .environment(appLock)
                .environment(workspace)
                .environment(draft)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
        }
        #endif
    }
}

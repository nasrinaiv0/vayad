import SwiftUI

@main
struct VayadApp: App {
    @State private var account = NativeAccount()

    @State private var appLock = DeviceAppLock()
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @AppStorage("vayad.theme") private var theme = "system"

    var body: some Scene {
        WindowGroup {
            ProtectedAppScene {
                AccountGate { RootView() }
            }
                .fontDesign(.rounded)
                .transaction { if lessMotion { $0.disablesAnimations = true } }
                .environment(appLock)
                .environment(account)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
        }
        #if os(macOS)
        .defaultSize(width: 1180, height: 820)
        #endif
        #if os(macOS)
        Settings {
            ProtectedAppScene { AccountGate { NavigationStack { SettingsView() } } }
                .fontDesign(.rounded)
                .transaction { if lessMotion { $0.disablesAnimations = true } }
                .frame(minWidth: 520, minHeight: 560)
                .environment(appLock)
                .environment(account)
                .preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
        }
        #endif
    }
}


/// Each sign-in owns its stores. All windows, including macOS Settings, share the same gate.
private struct AccountGate<Content: View>: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @ViewBuilder let content: () -> Content

    var body: some View {
        gatedContent.onChange(of:phase, initial:true) {
            if phase == .active { account.expireIfNeeded() }
        }
    }

    @ViewBuilder private var gatedContent: some View {
        if let grant = account.grant, let draft = account.draft {
            content().environment(draft).id(grant.user.id)
                .task(id:phase) {
                    guard phase == .active else { return }
                    while !Task.isCancelled {
                        await account.recheckPlan()
                        do { try await Task.sleep(for:.seconds(300)) } catch { return }
                    }
                }
        } else {
            WelcomeView()
        }
    }
}

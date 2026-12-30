import AuthenticationServices
import Combine
import SwiftUI

@main
struct VayadApp: App {
    @State private var account = NativeAccount()

    @State private var appLock = DeviceAppLock()
    @AppStorage("vayad.reduceMotion") private var lessMotion = false

    init() { Look.dressBars() }

    var body: some Scene {
        WindowGroup {
            ProtectedAppScene {
                AccountGate { RootView() }
            }
                .vayadLook()
                .transaction { if lessMotion { $0.disablesAnimations = true } }
                .modifier(AppleCredentialMonitor())
                .modifier(ChatKeeper())
                .environment(appLock)
                .environment(account)
                .modifier(ChosenTheme())
                .onOpenURL { if let route = AppRoute(url:$0) { AppRouter.shared.open(route) } }
        }
        #if os(macOS)
        .defaultSize(width: 1180, height: 820)
        #endif
        #if os(macOS)
        Settings {
            ProtectedAppScene { AccountGate { NavigationStack { SettingsView() } } }
                .vayadLook()
                .transaction { if lessMotion { $0.disablesAnimations = true } }
                .frame(minWidth: 520, minHeight: 560)
                .modifier(AppleCredentialMonitor())
                .environment(appLock)
                .environment(account)
                .modifier(ChosenTheme())
        }
        #endif
    }
}

/// AccountGate is not there before the first unlock. Keep revocation handling on
/// the containing scene, including a standalone macOS Settings window.
private struct AppleCredentialMonitor: ViewModifier {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content
            .onReceive(NotificationCenter.default.publisher(for:ASAuthorizationAppleIDProvider.credentialRevokedNotification)
                .receive(on:DispatchQueue.main)) { _ in
                    account.appleAuthorizationRevoked()
                }
            // Runs when Vayad comes forward, and when a saved Apple sign-in opens.
            .onChange(of:phase == .active ? account.appleCredential : nil, initial:true) { _, current in
                guard let expected = current else { return }
                // Notifications can be missed while suspended. Connectivity
                // failures are not evidence of a revoked Apple credential.
                ASAuthorizationAppleIDProvider().getCredentialState(forUserID:expected.identifier) { state, error in
                    guard error == nil, state == .revoked || state == .notFound || state == .transferred else { return }
                    Task { @MainActor in account.appleAuthorizationRevoked(matching:expected) }
                }
            }
    }
}

/// Each sign-in owns its stores. All windows, including macOS Settings, share the same gate.
private struct AccountGate<Content: View>: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @ViewBuilder let content: () -> Content

    var body: some View {
        gatedContent
            .onChange(of:phase, initial:true) {
                account.foreground = phase == .active
                if phase == .active { account.expireIfNeeded() }
            }
    }

    @ViewBuilder private var gatedContent: some View {
        if let grant = account.grant, let draft = account.draft {
            content().environment(draft).id(grant.user.id)
                .environment(\.weatherSky, account.weather.sky)
                #if os(iOS)
                .task(id: grant.login) { account.testFlight.start(account) }
                #endif
                .task(id:phase) {
                    guard phase == .active else { return }
                    while !Task.isCancelled {
                        await account.recheckPlan()
                        await account.refreshOwed()
                        await account.refreshNotices()
                        do { try await Task.sleep(for:.seconds(300)) } catch { return }
                    }
                }
        } else if account.awaitsUnlock {
            UnlockView()
        } else {
            WelcomeView()
        }
    }
}

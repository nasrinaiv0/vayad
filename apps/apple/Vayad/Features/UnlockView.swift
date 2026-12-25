import SwiftUI

/// A saved sign-in waits here. Face ID starts by itself once, and after a cancel the button asks again.
struct UnlockView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(\.scenePhase) private var phase
    @State private var asked = false

    var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                FoxChase().frame(height: 155)
                Text("Welcome back").font(.title.bold()).accessibilityAddTraits(.isHeader)
                Text(account.draft == nil ? "Use Face ID, Touch ID or your passcode to open your account." :
                        "Your session ended to keep your account safe. Your draft is waiting.")
                    .foregroundStyle(.secondary)
                Button { open() } label: {
                    Text(account.busy ? "Opening…" : "Open Vayad").frame(maxWidth: .infinity)
                }
                .buttonStyle(VayadActionStyle(primary: true)).disabled(account.busy)
                if !account.message.isEmpty { Text(account.message).font(.callout).foregroundStyle(.secondary) }
                Button("Sign in another way") { account.logout() }
                    .buttonStyle(.plain).font(.callout).frame(minHeight: 44).disabled(account.busy)
            }
            .multilineTextAlignment(.center).padding(24)
            .frame(maxWidth: 420).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .onChange(of: phase, initial: true) {
            if phase == .background { asked = false }
            guard phase == .active, !asked else { return }
            open()
        }
    }

    private func open() {
        asked = true
        let passed = appLock.takeVerified()
        Task { await account.resume(passed) }
    }
}

import LocalAuthentication
import SwiftUI

/// A saved sign-in waits here. Face ID starts by itself once, and after a cancel the button asks again.
struct UnlockView: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DeviceAppLock.self) private var appLock
    @Environment(\.scenePhase) private var phase
    @State private var asked = false

    var body: some View {
        ScrollView {
            VStack(spacing: 18) {
                FoxChase().frame(height: 140).accessibilityHidden(true)
                VStack(spacing: 6) {
                    Text("Welcome back").vayadFont(.title, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                    Text(account.draft == nil ? "Use Face ID, Touch ID or your passcode to open your account."
                         : "Your session ended to keep your account safe. Your invoice is waiting.")
                        .vayadFont(.callout).foregroundStyle(Look.inkSoft)
                }
                DeviceUnlockButtons(busy: account.busy || appLock.authenticating, open: open)
                if let message = appLock.message {
                    SettingsAnswerLine(answer: SettingsAnswer(words: message, isProblem: true))
                } else if !account.message.isEmpty {
                    SettingsAnswerLine(answer: SettingsAnswer(words: account.message, isProblem: true))
                }
                Button("Sign in another way") { account.endSignIn() }
                    .buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link).frame(minHeight: Look.control)
                    .disabled(account.busy || appLock.authenticating)
            }
            .multilineTextAlignment(.center).padding(24)
            .frame(maxWidth: 440).frame(maxWidth: .infinity)
        }
        .defaultScrollAnchor(.center)
        .background(Look.canvas)
        .onChange(of: phase, initial: true) {
            if phase == .background { asked = false }
            guard phase == .active, !asked else { return }
            open(.owner)
        }
        .onDisappear { account.recordTerms() }
    }

    private func open(_ method: DeviceUnlock) {
        asked = true
        Task {
            guard let passed = await appLock.authorizeSavedSession(using: method) else { return }
            guard account.awaitsUnlock, !account.busy, !appLock.locked else { passed.invalidate(); return }
            await account.resume(passed)
        }
    }
}

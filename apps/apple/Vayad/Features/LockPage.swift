import LocalAuthentication
import SwiftUI

/// The app waits behind this page until the device knows the person.
struct LockPage: View {
    @Environment(DeviceAppLock.self) private var lock
    @Environment(\.scenePhase) private var phase
    @State private var prompted = false

    var body: some View {
        GeometryReader { space in
            ScrollView {
                VStack(spacing: 18) {
                    VayadMark().frame(width: 72, height: 72).accessibilityHidden(true)
                    VStack(spacing: 6) {
                        Text("Vayad is locked").vayadFont(.title, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                        Text("Confirm it’s you to continue.").vayadFont(.callout).foregroundStyle(Look.inkSoft)
                    }
                    DeviceUnlockButtons(busy: lock.authenticating) { method in
                        prompted = true
                        Task { await lock.unlock(using: method) }
                    }
                    if let message = lock.message { SettingsAnswerLine(answer: SettingsAnswer(words: message, isProblem: true)) }
                }
                .multilineTextAlignment(.center).padding(24)
                .frame(maxWidth: 440).frame(maxWidth: .infinity, minHeight: space.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.hidden)
        }
        .background(Look.canvas)
        #if os(iOS)
        .onChange(of: phase, initial: true) {
            guard phase == .active, !prompted, DeviceUnlockButtons.biometricLabel != nil else { return }
            prompted = true
            Task { await lock.unlock() }
        }
        #endif
    }
}

/// Use the enrolled method's name. A phone without biometrics has just one action.
struct DeviceUnlockButtons: View {
    let busy: Bool
    let open: (DeviceUnlock) -> Void

    static var biometricLabel: LocalizedStringKey? {
        let context = LAContext()
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: nil) else { return nil }
        switch context.biometryType {
        case .faceID: return "Use Face ID"
        case .touchID: return "Use Touch ID"
        default: return nil
        }
    }

    var body: some View {
        VStack(spacing: 10) {
            #if os(iOS)
            if let label = Self.biometricLabel {
                Button { open(.owner) } label: {
                    Label(busy ? "Unlocking…" : label, icon: .shieldCheck).frame(maxWidth: .infinity)
                }
                .buttonStyle(.vayadPrimary).accessibilityIdentifier("Unlock Vayad")
                passcode.buttonStyle(.vayadQuiet)
            } else {
                passcode.buttonStyle(.vayadPrimary).accessibilityIdentifier("Unlock Vayad")
            }
            #else
            Button { open(.owner) } label: {
                Text(busy ? "Unlocking…" : "Unlock Vayad").frame(maxWidth: .infinity)
            }
            .buttonStyle(.vayadPrimary)
            #endif
        }
        .disabled(busy)
    }

    private var passcode: some View {
        Button { open(.passcode) } label: {
            Label("Use device passcode", icon: .key).frame(maxWidth: .infinity)
        }
    }
}

/// Hides everything in the list of open apps.
struct LockCover: View {
    var body: some View {
        Look.canvas.ignoresSafeArea()
            .overlay { VayadMark().frame(width: 72, height: 72) }
            .accessibilityHidden(true)
    }
}

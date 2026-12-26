import SwiftUI

/// Nothing of the app is behind this page until the device knows the person.
struct LockPage: View {
    @Environment(DeviceAppLock.self) private var lock

    var body: some View {
        GeometryReader { space in
            ScrollView {
                VStack(spacing: 18) {
                    VayadMark().frame(width: 72, height: 72).accessibilityHidden(true)
                    VStack(spacing: 6) {
                        Text("Vayad is locked").vayadFont(.title, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                        Text("Use Face ID, Touch ID or your passcode to open it.").vayadFont(.callout).foregroundStyle(Look.inkSoft)
                    }
                    Button { Task { await lock.unlock() } } label: {
                        Text(lock.authenticating ? "Unlocking…" : "Unlock Vayad").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.vayadPrimary).disabled(lock.authenticating)
                    if let message = lock.message { SettingsAnswerLine(answer: SettingsAnswer(words: message, isProblem: true)) }
                }
                .multilineTextAlignment(.center).padding(24)
                .frame(maxWidth: 440).frame(maxWidth: .infinity, minHeight: space.size.height)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
        .background(Look.canvas)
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

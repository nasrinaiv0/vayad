import SwiftUI

extension View {
    /// For the page an invoice is edited on: it knows the plan and the business, and nothing typed there gets lost.
    /// Leaving the page saves the invoice in the account when Premium allows it.
    func keepsDraft() -> some View { modifier(DraftKeeper()) }
}

private struct DraftKeeper: ViewModifier {
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content
            .task(id: account.premium) {
                draft.wake()
                await draft.follow(premium: account.premium, service: account.service)
            }
            // iOS may end the app at any time after this.
            .onChange(of: phase) { if phase != .active { draft.flush() } }
            .onDisappear {
                draft.flush()
                Task { await draft.autosave() }
            }
    }
}

/// Where the invoice is kept at this moment, in the words of the Android app.
struct DraftStatus: View {
    @Environment(DraftStore.self) private var draft

    var body: some View {
        HStack(spacing: 6) {
            VayadIcon(icon, size: 16)
            words
        }
        .vayadFont(.footnote).foregroundStyle(draft.deviceState == .unavailable ? Look.late : Look.muted)
        .accessibilityElement(children: .combine)
    }

    private var icon: VayadIcon.Name {
        if draft.deviceState == .unavailable { return .alertCircle }
        return draft.isSaved ? .cloud : .check
    }

    private var words: Text {
        switch draft.deviceState {
        case .unavailable: Text("Not saved on this device")
        case .saving: Text("Saving…")
        case .idle, .saved:
            if draft.cloud == .saving { Text("Saving…") }
            else if draft.isSaved { Text("Saved in your account") }
            else if draft.isBlank { Text("Saves on this device as you type") }
            else { Text("Saved on this device") }
        }
    }
}

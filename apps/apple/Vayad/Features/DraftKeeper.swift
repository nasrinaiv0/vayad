import SwiftUI

extension View {
    /// For the page a draft is edited on: it knows the plan and the business, and nothing typed there gets lost.
    /// Leaving the page saves the draft in the account when Premium allows it.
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

/// Where the draft is kept at this moment, in the words of the Android app.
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
        case .unavailable: Text("Draft · Not saved on this device")
        case .saving: Text("Draft · Saving…")
        case .idle, .saved:
            if draft.cloud == .saving { Text("Draft · Saving…") }
            else if draft.isSaved { Text("Draft · Saved in your account") }
            else { Text("Draft · Changes saved on this device") }
        }
    }
}

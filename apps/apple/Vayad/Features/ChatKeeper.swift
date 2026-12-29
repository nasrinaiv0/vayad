import SwiftUI

/// Keeps the chats of whoever is signed in on this device, and ends them with that person's draft. A sign-in that ends by
/// itself keeps the draft, so its chats wait too.
struct ChatKeeper: ViewModifier {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var kept: ChatStore?

    func body(content: Content) -> some View {
        content
            .onChange(of: account.draft.map { ObjectIdentifier($0) }, initial: true) { follow() }
            // A locked device can refuse to open or write the file. Then it is tried again here.
            .onChange(of: phase) { if phase == .active { follow() } }
    }

    private func follow() {
        guard !account.deletionOnly else { return }
        if let kept, kept !== account.draft?.chats { kept.end() }
        kept = account.draft?.chats
        if let draft = account.draft { draft.chats.keep(for: draft.owner) }
    }
}

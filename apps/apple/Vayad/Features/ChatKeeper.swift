import SwiftUI

/// Keeps the chats of whoever is signed in on this device, and removes them when that person signs out. It
/// belongs on the scene and not inside the account, so signing out of a locked app works too.
struct ChatKeeper: ViewModifier {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var kept: ChatStore?

    func body(content: Content) -> some View {
        content
            .onChange(of: account.draft.map { ObjectIdentifier($0) }, initial: true) { follow() }
            // A locked device can refuse to open or write the file. Then it is tried again here.
            .onChange(of: phase) { if phase == .active { follow() } }
            .onChange(of: account.staysSignedIn) { _, stays in
                if !stays, account.draft == nil { ChatDisk.standard.eraseAll() }
            }
    }

    private func follow() {
        if let kept, kept !== account.draft?.chats { kept.end() }
        kept = account.draft?.chats
        if let draft = account.draft { draft.chats.keep(for: draft.owner) }
    }
}

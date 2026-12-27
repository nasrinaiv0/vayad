import SwiftUI

/// Automation › the reminders whose day has come, in the same rows as on Home and in Notifications.
struct ReadyToSend: View {
    let desk: MessageDesk
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase

    var body: some View {
        // The list is asked for even while there is nothing to show.
        VStack(spacing: 0) { if !desk.ready.isEmpty { ReadyNotices(plans: desk.ready, desk: desk, tell: tell) } }
            .task { await load() }
            // The app can stay open overnight, and the next morning another reminder is ready.
            .onChange(of: phase) { if phase == .active { Task { await load() } } }
    }

    private func load() async {
        if let grant = account.grant { await desk.load(account.service, grant) }
    }
}

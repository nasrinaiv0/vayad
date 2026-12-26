import SwiftUI

/// Automation › the reminders whose day has come, each with one button that opens the right app with the text in it.
struct ReadyToSend: View {
    let desk: MessageDesk
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var outgoing: OutgoingReminder?
    @State private var open: OpenPlan?

    var body: some View {
        // The list is asked for even while there is nothing to show.
        VStack(spacing: 0) { if !desk.ready.isEmpty { readyCard } }
            .task { await load() }
            // The app can stay open overnight, and the next morning another reminder is ready.
            .onChange(of: phase) { if phase == .active { Task { await load() } } }
            .sendsReminders($outgoing, desk: desk, tell: tell)
            .sheet(item: $open) { MessagePlanSheet(id: $0.id, desk: desk).modifier(AppLockPrivacyCover()) }
    }

    private var readyCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Ready to send", subtitle: "You read each one and press send yourself.")
            CardRows(rows: desk.ready) { plan in
                if let step = plan.readyStep {
                    ReadyRow(plan: plan, step: step, isBusy: desk.isBusy, open: { open = OpenPlan(id: plan.id) }) {
                        outgoing = OutgoingReminder(plan: plan, step: step, app: step.channel)
                    }
                }
            }
        }
        .card()
    }

    private func load() async {
        if let grant = account.grant { await desk.load(account.service, grant) }
    }

    struct OpenPlan: Identifiable { let id: UUID }
}

/// Who gets it, in which app, and the button that opens that app.
private struct ReadyRow: View {
    let plan: MessagePlan
    let step: MessagePlan.Step
    let isBusy: Bool
    let open: () -> Void
    let send: () -> Void

    var body: some View {
        Beside {
            Button(action: open) {
                HStack(spacing: Look.gap) {
                    ClientAvatar(name: plan.name)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: plan.name).vayadFont(.body, .medium).foregroundStyle(Look.ink)
                        Text(verbatim: "\(step.channel.label) · \(plan.label)").vayadFont(.footnote).foregroundStyle(Look.muted)
                    }
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 48).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityHint("Shows the message and the other reminders")
        } trailing: {
            Button(action: send) { Label("Send", icon: step.channel.icon, size: 18) }
                .buttonStyle(.vayadPrimary).disabled(isBusy)
                .accessibilityLabel(Text(verbatim: String(localized: "Send to \(plan.name) in \(step.channel.label)")))
        }
    }
}

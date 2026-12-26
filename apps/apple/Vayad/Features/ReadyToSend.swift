import SwiftUI

/// Automation › the reminders that the person sends themselves. The ones whose day has come stand first, each with
/// one button that opens the right app with the text in it.
struct ReadyToSend: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.scenePhase) private var phase
    @State private var desk = MessageDesk()
    @State private var outgoing: OutgoingReminder?
    @State private var open: OpenPlan?
    let tell: (WorkNotice) -> Void

    var body: some View {
        VStack(spacing: Look.gap) {
            if !desk.ready.isEmpty { readyCard }
            plansCard
        }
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

    private var plansCard: some View {
        VStack(alignment: .leading, spacing: 4) {
            switch desk.shape {
            case .loading: LoadingLine(label: "Loading your reminders")
            case .failed(let message):
                SectionHeading("Your reminders")
                Text(verbatim: message).vayadFont(.subheadline).foregroundStyle(Look.muted)
                Button("Try again") { Task { await load() } }.buttonStyle(.vayadQuiet).padding(.top, 6)
            case .ready:
                let waiting = desk.open.filter { $0.readyStep == nil }
                if !waiting.isEmpty {
                    SectionHeading("Your reminders")
                    CardRows(rows: waiting) { plan in
                        Button { open = OpenPlan(id: plan.id) } label: { PlanRow(plan: plan) }.buttonStyle(.plain)
                    }
                    Divider().overlay(Look.hairline)
                }
                startLink
            }
        }
        .card()
    }

    @ViewBuilder private var startLink: some View {
        let row = VayadRow("Plan reminders", detail: "Vayad says when each one is due. You send it in WhatsApp, Viber or another app.", icon: .bell, opens: true)
        if case .ready(let report) = account.owed.state, !report.clients.isEmpty {
            NavigationLink { OwedPage(report: report, place: String(localized: "Automation")) } label: { row }.buttonStyle(.plain)
        } else {
            VayadRow("Plan reminders", detail: "Open a client on the Clients page and plan reminders for an unpaid estimate.", icon: .bell)
        }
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

/// A plan that waits for its next day, or for the person.
struct PlanRow: View {
    let plan: MessagePlan

    var body: some View {
        VayadRow(verbatim: plan.name, detail: plan.summary, icon: plan.nextStep?.channel.icon ?? .bell, opens: true) {
            Text(verbatim: Money.format(string: plan.balance, currency: plan.currency))
        }
    }
}

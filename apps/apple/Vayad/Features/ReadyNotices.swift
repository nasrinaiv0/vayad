import SwiftUI

/// The reminders whose day has come, each one tap away from the app it goes through. Vayad sends nothing itself, and a
/// reminder counts as sent only when the person says so.
struct ReadyNotices: View {
    let plans: [MessagePlan]
    let desk: MessageDesk
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @State private var outgoing: OutgoingReminder?
    @State private var shown: Shown?
    @State private var checking: UUID?

    private struct Shown: Identifiable { let id: UUID }

    var body: some View {
        NoticeGroup(title: "Ready to send") {
            CardRows(rows: plans) { plan in
                if let step = plan.readyStep { row(plan, step) }
            }
        }
        .sendsReminders($outgoing, desk: desk, tell: tell)
        .sheet(item: $shown) { MessagePlanSheet(id: $0.id, desk: desk).modifier(AppLockPrivacyCover()) }
    }

    private func row(_ plan: MessagePlan, _ step: MessagePlan.Step) -> some View {
        ReadyLine(plan: plan, step: step, opens: plan.way(step, in: step.channel, from: desk.sender).opens,
                  isBusy: desk.isBusy || checking != nil) { wish in
            switch wish {
            case .otherApp: shown = Shown(id: plan.id)
            case .send: send(plan, step)
            case .sent: settle(plan, step, sent: true)
            case .skip: settle(plan, step, sent: false)
            }
        }
    }

    private func send(_ plan: MessagePlan, _ step: MessagePlan.Step) {
        guard let grant = account.grant, checking == nil else { return }
        checking = plan.id
        Task {
            defer { checking = nil }
            guard let now = try? await account.service.messagePlans(grant) else {
                return tell(WorkNotice("Vayad couldn’t check this reminder. Check your connection.", isProblem: true))
            }
            switch ReadyCheck(plan, among: now) {
            case .due(let same): outgoing = OutgoingReminder(plan: same, step: step, app: step.channel)
            case .changed:
                await desk.load(account.service, grant)
                tell(WorkNotice("This reminder just changed. Look at it again before you send it.", isProblem: true))
            case .notNeeded:
                await desk.load(account.service, grant)
                tell(WorkNotice("This reminder isn’t needed anymore."))
            }
        }
    }

    private func settle(_ plan: MessagePlan, _ step: MessagePlan.Step, sent: Bool) {
        guard let grant = account.grant else { return }
        Task {
            if let problem = await desk.settle(step, of: plan, in: step.channel, sent: sent, account.service, grant) {
                return tell(WorkNotice(verbatim: problem, isProblem: true))
            }
            tell(sent ? WorkNotice("Marked as sent") : WorkNotice("Skipped"))
        }
    }
}

/// Who gets it, what it is about, and the button that opens the app.
private struct ReadyLine: View {
    enum Wish { case otherApp, send, sent, skip }
    let plan: MessagePlan
    let step: MessagePlan.Step
    /// False when the app isn't on this device or the client has no address for it. The reminder itself says why.
    let opens: Bool
    let isBusy: Bool
    let act: (Wish) -> Void

    var body: some View {
        Beside {
            let row = VayadRow(verbatim: plan.name, detail: detail, icon: step.channel.icon)
            if let client = plan.client {
                NavigationLink { ClientProfileView(id: client.id, name: client.name) } label: { row }.buttonStyle(.plain)
            } else { row }
        } trailing: {
            HStack(spacing: 0) {
                Button(opens ? "Send" : "Choose another app") { act(opens ? .send : .otherApp) }
                    .buttonStyle(.vayadQuiet).disabled(isBusy)
                    .accessibilityLabel(opens ? Text("Send to \(plan.name) in \(step.channel.label)") : Text("Choose another app for \(plan.name)"))
                more
            }
        }
    }

    private var more: some View {
        Menu {
            Button { act(.otherApp) } label: { Label("Choose another app", systemSized: .share) }
            Button { act(.sent) } label: { Label("Mark as sent", systemSized: .check) }
            Button { act(.skip) } label: { Label("Skip this one", systemSized: .forward) }
        } label: {
            VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(minWidth: Look.control, minHeight: Look.control).contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).disabled(isBusy)
        .accessibilityLabel(Text("More for \(plan.name)"))
    }

    private var detail: String {
        let amount = Money.format(string: plan.balance, currency: plan.currency), day = Dates.short(plan.due_date)
        let due = plan.due_date < Dates.today() ? String(localized: "\(amount) · was due \(day)") : String(localized: "\(amount) · due \(day)")
        return plan.client == nil ? due : [plan.label, due].joined(separator: " · ")
    }
}

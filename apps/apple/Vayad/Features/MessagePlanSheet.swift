import SwiftUI

/// One plan: the message that is ready, whose words can still change, the other days, and Pause and Remove.
struct MessagePlanSheet: View {
    let id: UUID
    let desk: MessageDesk
    /// Opens with the keyboard in the message.
    var edits = false
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    /// Another app than the planned one, for this message only.
    @State private var other: MessagePlan.App?
    /// Other words, for this message only.
    @State private var words: String?
    @State private var outgoing: OutgoingReminder?
    @State private var removing = false
    @State private var notice: WorkNotice?

    var body: some View {
        NavigationStack {
            SheetForm {
                if let plan = desk.plan(id) { content(plan) } else {
                    Text("These reminders have finished or were removed.").vayadFont(.subheadline).foregroundStyle(Look.muted)
                }
            }
            .navigationTitle(Text(verbatim: desk.plan(id)?.name ?? ""))
            .sheetClose { dismiss() }
            .workNotice($notice)
            .sendsReminders($outgoing, desk: desk) { notice = $0 }
            .alert("Remove these reminders?", isPresented: $removing) {
                Button("Remove", role: .destructive) { change(.remove) }
                Button("Keep", role: .cancel) {}
            } message: { Text("Vayad forgets the messages that are left. The invoice stays as it is.") }
        }
        .presentationDetents([.large])
    }

    @ViewBuilder private func content(_ plan: MessagePlan) -> some View {
        Text(verbatim: "\(plan.label) · \(Money.format(string: plan.balance, currency: plan.currency))")
            .vayadFont(.subheadline).foregroundStyle(Look.muted)
        if let step = plan.readyStep { ready(step, of: plan) } else { Text(verbatim: plan.summary).vayadFont(.body, .medium) }
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("All reminders")
            CardRows(rows: plan.steps) { step in
                VayadRow(verbatim: Dates.long(step.send_on), detail: step.channel.label, icon: step.channel.icon) {
                    StatusChip(verbatim: step.status.label, tone: step.status == .sent ? .paid : .neutral)
                }
            }
        }
        buttons(plan)
    }

    private func ready(_ step: MessagePlan.Step, of plan: MessagePlan) -> some View {
        let app = other ?? step.channel
        var edited = step
        edited.words = words ?? step.words
        let outgoing = OutgoingReminder(plan: plan, step: edited, app: app)
        return VStack(alignment: .leading, spacing: 14) {
            ChoiceField(name: "Send in", choices: MessagePlan.App.allCases, current: app, label: \.label) { other = $0 }
            MessageLetter(words: Binding(get: { edited.words }, set: { words = $0 }), message: plan.message(from: desk.sender), app: app,
                          client: plan.recipient, startsTyping: edits)
            Button { self.outgoing = outgoing } label: { Text("Send").frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(!plan.way(edited, in: app, from: desk.sender).opens)
            Button("Skip this one") { skip(step, of: plan, in: app) }.buttonStyle(.vayadQuiet)
        }
        .disabled(desk.isBusy)
        .onChange(of: step.position) { (other, words) = (nil, nil) }
    }

    @ViewBuilder private func buttons(_ plan: MessagePlan) -> some View {
        if plan.state != .finished {
            VStack(spacing: 10) {
                if plan.state == .running { Button("Pause") { change(.pause) }.buttonStyle(.vayadQuiet) }
                if plan.state == .paused { Button("Continue") { change(.continue) }.buttonStyle(.vayadPrimary) }
                Button("Remove") { removing = true }.buttonStyle(.vayadQuiet)
            }
            .frame(maxWidth: .infinity).disabled(desk.isBusy)
        }
    }

    private func change(_ change: MessageDesk.Change) {
        guard let grant = account.grant, let plan = desk.plan(id) else { return }
        Task {
            if let problem = await desk.change(plan, change, account.service, grant) { notice = WorkNotice(verbatim: problem, isProblem: true) }
            else if change == .remove { dismiss() }
        }
    }

    private func skip(_ step: MessagePlan.Step, of plan: MessagePlan, in app: MessagePlan.App) {
        guard let grant = account.grant else { return }
        Task {
            let problem = await desk.settle(step, of: plan, in: app, sent: false, account.service, grant)
            notice = problem.map { WorkNotice(verbatim: $0, isProblem: true) } ?? WorkNotice("Skipped")
        }
    }
}

/// Exactly what the client would get in the chosen app, or why it can't go there.
struct MessagePreview: View {
    let way: SendWay
    /// The whole text, for an app that can't be opened yet.
    let whole: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(verbatim: text).vayadFont(.body).foregroundStyle(Look.ink).textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14).background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
            if let note { Text(verbatim: note).vayadFont(.footnote).foregroundStyle(way.opens ? Look.muted : Look.late) }
        }
    }

    private var text: String { if case .open(let opening) = way { opening.text } else { whole } }
    private var note: String? {
        switch way {
        case .missing(let missing): missing.words
        case .phoneOnly: String(localized: "This app opens only on a phone. Choose another app.")
        case .open(let opening): opening.pick ? String(localized: "You choose the chat in the other app.") : nil
        }
    }
}

extension MessagePlan.Step.Status {
    var label: String {
        switch self {
        case .planned: String(localized: "Planned")
        case .sent: String(localized: "Sent")
        case .skipped: String(localized: "Skipped")
        }
    }
}

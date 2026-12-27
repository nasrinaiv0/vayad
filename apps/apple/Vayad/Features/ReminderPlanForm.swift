import SwiftUI

/// Plans the reminders for one estimate: a ready-made plan, an app, and up to twelve days with their words.
struct ReminderPlanForm: View {
    let estimate: ClientProfile.Estimate
    let client: ClientCard
    let desk: MessageDesk
    let started: () -> Void
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var draft: ReminderDraft
    @State private var app: MessagePlan.App
    @State private var kind: PlanStarter.Kind? = .standard
    @State private var problem: String?

    init(estimate: ClientProfile.Estimate, client: ClientCard, desk: MessageDesk, started: @escaping () -> Void) {
        self.estimate = estimate
        self.client = client
        self.desk = desk
        self.started = started
        let app = client.preferred ?? client.ways.first ?? .whatsapp
        _app = State(initialValue: app)
        _draft = State(initialValue: ReminderDraft(estimate: estimate.id, due: estimate.due_date, client: client.name, app: app))
    }

    var body: some View {
        NavigationStack {
            SheetForm {
                VStack(alignment: .leading, spacing: 6) {
                    Text(verbatim: heading).vayadFont(.body, .medium)
                    Text("Vayad says when each reminder is ready. You open the app and press send yourself.")
                        .vayadFont(.footnote).foregroundStyle(Look.muted)
                }
                ChoiceField(name: "Ready-made plan", choices: ReminderDraft.ready, current: kind, words: String(localized: "Your own plan"), label: \.label) { use($0) }
                ChoiceField(name: "Send in", choices: MessagePlan.App.allCases, current: app, label: \.label) { choose($0) }
                if let missing { Text(verbatim: missing.words).vayadFont(.footnote).foregroundStyle(Look.muted) }
                lines
            }
            .formFoot {
                if let words = problem ?? draft.problem()?.words { Text(verbatim: words).vayadFont(.subheadline).foregroundStyle(Look.late) }
                Button(action: start) { Text(desk.isBusy ? "Saving…" : "Start reminders").frame(maxWidth: .infinity) }
                    .buttonStyle(.vayadPrimary).disabled(desk.isBusy || draft.problem() != nil)
            }
            .navigationTitle("Start reminders")
            .sheetClose { dismiss() }
        }
        .interactiveDismissDisabled(desk.isBusy || kind == nil)
        .presentationDetents([.large])
    }

    private var lines: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Reminders")
            CardRows(rows: draft.lines.sorted { $0.day < $1.day }) { line in
                NavigationLink { page(line) } label: {
                    VayadRow(verbatim: Dates.long(line.day), detail: line.app.label, icon: line.app.icon, opens: true)
                }
                .buttonStyle(.plain)
            }
            if draft.lines.count < ReminderDraft.most {
                Button {
                    draft.add()
                    kind = nil
                } label: { Label("Add a reminder", icon: .plus, size: 18) }
                .buttonStyle(CardLink())
            }
        }
    }

    private func page(_ line: ReminderDraft.Line) -> some View {
        ReminderLinePage(line: line, estimate: estimate, client: client, sender: desk.sender) { changed in
            guard let place = draft.lines.firstIndex(where: { $0.id == line.id }) else { return }
            if let changed { draft.lines[place] = changed } else { draft.lines.remove(at: place) }
            kind = nil
        }
    }

    /// The first thing that an app in this plan needs and the client page doesn't have.
    private var missing: SendWay.Missing? {
        for line in draft.lines {
            if case .missing(let what) = SendWay(line.app, to: client, text: "", short: "", subject: "") { return what }
        }
        return nil
    }

    private var heading: String {
        let number = estimate.number.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Invoice")
        return "\(number) · \(Money.format(string: estimate.balance, currency: estimate.currency))"
    }

    private func use(_ next: PlanStarter.Kind) {
        kind = next
        draft.use(next, in: app)
    }

    private func choose(_ next: MessagePlan.App) {
        app = next
        draft.send(in: next)
    }

    private func start() {
        guard let grant = account.grant else { return }
        problem = nil
        Task {
            problem = await desk.start(draft.plan(), account.service, grant)
            guard problem == nil else { return }
            dismiss()
            started()
        }
    }
}

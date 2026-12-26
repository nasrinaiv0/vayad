import SwiftUI

/// The client page's reminders: one line for every estimate that is still open.
struct ClientReminders: View {
    let profile: ClientProfile
    let client: ClientCard
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @State private var desk = MessageDesk()
    @State private var sheet: Sheet?

    private enum Sheet: Identifiable {
        case plan(ClientProfile.Estimate), open(UUID)
        var id: UUID { switch self { case .plan(let estimate): estimate.id; case .open(let id): id } }
    }

    private var estimates: [ClientProfile.Estimate] { profile.estimates.filter(\.isOpen) }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Reminders")
            if client.opted_out {
                Text("This client wants no reminders, so none are planned.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            } else {
                switch desk.shape {
                case .loading: LoadingLine(label: "Loading reminders")
                case .failed(let message):
                    Text(verbatim: message).vayadFont(.subheadline).foregroundStyle(Look.muted)
                    Button("Try again") { Task { await load() } }.buttonStyle(.vayadQuiet).padding(.top, 6)
                case .ready: CardRows(rows: estimates) { row($0) }
                }
            }
        }
        .card()
        .task(id: profile) { await load() }
        .sheet(item: $sheet) { shown($0).modifier(AppLockPrivacyCover()) }
    }

    @ViewBuilder private func row(_ estimate: ClientProfile.Estimate) -> some View {
        let label = estimate.number.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Invoice")
        if let plan = desk.plan(for: estimate, of: client.id) {
            Button { sheet = .open(plan.id) } label: { VayadRow(verbatim: label, detail: plan.summary, icon: .bell, opens: true) }
                .buttonStyle(.plain)
        } else {
            Button { sheet = .plan(estimate) } label: {
                VayadRow(verbatim: label, detail: String(localized: "Plan reminders"), icon: .bell, opens: true)
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder private func shown(_ sheet: Sheet) -> some View {
        switch sheet {
        case .plan(let estimate):
            ReminderPlanForm(estimate: estimate, client: client, desk: desk) { tell(WorkNotice("Reminders planned")) }
        case .open(let id): MessagePlanSheet(id: id, desk: desk, tell: tell)
        }
    }

    private func load() async {
        guard !client.opted_out, let grant = account.grant else { return }
        await desk.load(account.service, grant)
    }
}

import SwiftUI

/// Every invoice with reminders: what comes next, in which app, and how to stop it.
struct RunningReminders: View {
    private struct Client: Hashable {
        let id: UUID
        let name: String
    }
    private struct Planned: Identifiable { let id: UUID }
    private static let first = 4

    let studio: PlanStudio
    let desk: MessageDesk
    let open: (PlanSheet) -> Void
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @State private var showsAll = false
    @State private var shown: Planned?
    @State private var client: Client?
    @State private var removing: MessagePlan?

    var body: some View {
        let plans = MessagePlan.inOrder(desk.plans)
        VStack(spacing: 0) {
            switch desk.shape {
            case .loading: LoadingLine(label: "Loading your reminders").card()
            case .failed(let message): ErrorState(message: message) { await load() }.card()
            case .ready: if !plans.isEmpty { list(plans).card() }
            }
        }
        .sheet(item: $shown) { MessagePlanSheet(id: $0.id, desk: desk).modifier(AppLockPrivacyCover()) }
        .navigationDestination(item: $client) { ClientProfileView(id: $0.id, name: $0.name) }
        .confirmationDialog("Remove these reminders?", isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }),
                            titleVisibility: .visible, presenting: removing) { plan in
            Button("Remove", role: .destructive) { remove(plan) }
            Button("Keep them", role: .cancel) {}
        } message: { _ in
            Text("The days that are left and what you marked as sent are deleted. You can’t undo this.")
        }
    }

    private func list(_ plans: [MessagePlan]) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading("Running reminders")
            CardRows(rows: showsAll ? plans : Array(plans.prefix(Self.first))) { row($0) }.disabled(desk.isBusy)
            if plans.count > Self.first {
                Button(showsAll ? "Show less" : "Show all \(plans.count)") { showsAll.toggle() }.buttonStyle(CardLink())
            }
            Text("Changing the map doesn’t change these reminders.").vayadFont(.footnote).foregroundStyle(Look.muted).padding(.top, 6)
            if ReminderOffer.changes(studio.plan.reminders, desk.plans).contains(where: \.isReady) {
                Button("Use for running reminders") { open(.change) }.buttonStyle(.vayadQuiet).padding(.top, 6)
            }
        }
    }

    private func row(_ plan: MessagePlan) -> some View {
        HStack(spacing: 0) {
            Button { shown = Planned(id: plan.id) } label: {
                HStack(spacing: Look.gap) {
                    ClientAvatar(name: plan.name)
                    VStack(alignment: .leading, spacing: 1) {
                        Text(verbatim: plan.name).vayadFont(.body, .medium).foregroundStyle(Look.ink).lineLimit(3)
                        Text(verbatim: "\(plan.label) · \(Money.format(string: plan.balance, currency: plan.currency))").vayadFont(.footnote).foregroundStyle(Look.muted)
                        Text(verbatim: plan.summary).vayadFont(.footnote, .medium).foregroundStyle(plan.state == .paused ? Look.due : plan.ready == nil ? Look.inkSoft : Look.paid)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
                }
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityHint("Shows the message and the other reminders")
            Menu { menu(plan) } label: {
                VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityLabel(Text("More for \(plan.name), \(plan.label)"))
        }
    }

    @ViewBuilder private func menu(_ plan: MessagePlan) -> some View {
        if plan.state == .paused { Button { change(plan, .continue) } label: { Label("Continue", systemSized: .play) } }
        else { Button { change(plan, .pause) } label: { Label("Pause", systemSized: .pause) } }
        if let person = plan.client {
            Button { client = Client(id: person.id, name: person.name) } label: { Label("Open client", systemSized: .person) }
        }
        Button(role: .destructive) { if plan.canReturn() { remove(plan) } else { removing = plan } } label: { Label("Remove", systemSized: .trash) }
    }

    private func load() async {
        if let grant = account.grant { await desk.load(account.service, grant) }
    }

    private func change(_ plan: MessagePlan, _ change: MessageDesk.Change) {
        guard let grant = account.grant else { return }
        Task { if let problem = await desk.change(plan, change, account.service, grant) { tell(WorkNotice(verbatim: problem, isProblem: true)) } }
    }

    private func remove(_ plan: MessagePlan) {
        guard let grant = account.grant else { return }
        Task {
            if let problem = await desk.change(plan, .remove, account.service, grant) { return tell(WorkNotice(verbatim: problem, isProblem: true)) }
            tell(WorkNotice("Reminders removed", undo: plan.canReturn() ? { bringBack(plan) } : nil))
        }
    }

    private func bringBack(_ plan: MessagePlan) {
        guard let grant = account.grant else { return }
        Task { if let problem = await desk.bringBack(plan, account.service, grant) { tell(WorkNotice(verbatim: problem, isProblem: true)) } }
    }
}

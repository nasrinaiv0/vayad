import SwiftUI

/// What opens from the map, the list and the cards below. A reminder is known by its number, not its place, so an undo
/// can't put another one behind an open sheet.
enum PlanSheet: Identifiable, Hashable {
    case invoices, clients, flows, start, change, step(Int), info(PlanInfo)
    var id: Self { self }
}

struct PlanSheetView: View {
    let sheet: PlanSheet
    let studio: PlanStudio
    let desk: MessageDesk
    /// The plan as it was when the sheet opened. A reminder that is removed keeps its page until the sheet has left.
    @State private var plan: PlanDraft
    @State private var isBusy = false
    @Environment(\.dismiss) private var dismiss

    init(sheet: PlanSheet, studio: PlanStudio, desk: MessageDesk) {
        self.sheet = sheet
        self.studio = studio
        self.desk = desk
        _plan = State(initialValue: studio.plan)
    }

    var body: some View {
        NavigationStack { content.sheetClose { dismiss() } }
            .presentationDragIndicator(.visible)
            .interactiveDismissDisabled(isBusy)
    }

    @ViewBuilder private var content: some View {
        switch sheet {
        case .invoices: PlanInvoices()
        case .clients: PlanClients(studio: studio, button: "Save changes") { dismiss() }
        case .flows: FlowChooser(studio: studio)
        case .info(let page): PlanInfoPage(page: page, studio: studio)
        case .start: StartFlow(studio: studio, desk: desk, isBusy: $isBusy) { dismiss() }
        case .change:
            StartReminders(start: ReminderStart(changes: ReminderOffer.changes(studio.plan.reminders, desk.plans)), studio: studio, desk: desk,
                           isBusy: $isBusy) { dismiss() }
        case .step(let key):
            if let index = plan.index(of: key) { StepForm(studio: studio, plan: plan, index: index) }
        }
    }
}

/// Which invoices the plan looks after.
private struct PlanInvoices: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm {
            Text("This plan looks after every unpaid invoice of the clients you choose.").vayadFont(.body)
            Button { dismiss() } label: { Text("Done").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
        }
        .navigationTitle("Invoices")
        .presentationDetents([.medium, .large])
    }
}

/// What the lower half of the map stands for in a person's own plan.
enum PlanInfo: Hashable {
    case check, paid, review

    var title: LocalizedStringKey {
        switch self {
        case .check: "Check payment & replies"
        case .paid: "Paid in full"
        case .review: "Needs review"
        }
    }
    fileprivate var text: LocalizedStringKey {
        switch self {
        case .check: "Before a message is ready, Vayad checks that something is still left to pay. You see replies in your own apps, so look there before you send."
        case .paid: "Reminders stop by themselves when the invoice is paid or archived. After a part payment, the next message asks only for the rest."
        case .review: "When a client answers or needs more time, pause their reminders. Continue when you’re ready, or skip one message."
        }
    }
    fileprivate var test: PlanTest? {
        switch self {
        case .check: nil
        case .paid: .paid
        case .review: .reply
        }
    }
}

private struct PlanInfoPage: View {
    let page: PlanInfo
    let studio: PlanStudio
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm {
            Text(page.text).vayadFont(.body)
            if let test = page.test {
                Button {
                    studio.test = test
                    dismiss()
                } label: { Text("Test this path").frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary)
            }
        }
        .navigationTitle(page.title)
        .presentationDetents([.medium, .large])
    }
}

/// Three ready-made flows, each with its days on one line so they can be compared at a glance.
private struct FlowChooser: View {
    let studio: PlanStudio
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        SheetForm {
            Text("Start from one and change anything. You can undo it. Days count from the due date.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            ForEach(PlanDraft.flows, id: \.self) { flow in
                let isCurrent = flow == studio.plan.flow
                Button {
                    studio.use(flow)
                    dismiss()
                } label: { row(flow, isCurrent) }
                .buttonStyle(.plain).accessibilityAddTraits(isCurrent ? .isSelected : [])
            }
        }
        .navigationTitle("Ready-made flows")
    }

    private func row(_ flow: PlanStarter.Kind, _ isCurrent: Bool) -> some View {
        HStack(spacing: Look.gap) {
            VStack(alignment: .leading, spacing: 6) {
                Text(verbatim: flow.label).vayadFont(.body, .semibold)
                Text(verbatim: flow.hint).vayadFont(.subheadline).foregroundStyle(Look.muted)
                HStack(spacing: 6) {
                    ForEach(flow.days, id: \.self) { day in
                        Text(verbatim: day.formatted(.number.sign(strategy: .always(includingZero: false))))
                            .vayadFont(.caption, .semibold).monospacedDigit().foregroundStyle(Look.link).lineLimit(1).fixedSize()
                            .padding(.horizontal, 7).padding(.vertical, 3).background(Look.surface, in: Capsule())
                    }
                }
                .dynamicTypeSize(...DynamicTypeSize.xxLarge).accessibilityHidden(true)
            }
            .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
            if isCurrent { VayadIcon(.check, size: 20).foregroundStyle(Look.link) }
        }
        .padding(14).background(Look.raised, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .contentShape(Rectangle())
    }
}

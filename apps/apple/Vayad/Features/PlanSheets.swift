import SwiftUI

/// What opens from the map, the list and the cards below. A step is known by its number, not its place, so an undo
/// can't put another one behind an open sheet.
enum PlanSheet: Identifiable, Hashable {
    case folders, clients, check, afterPaid, afterAnswer, starters, details
    case step(Int), add(Int), outcome(paid: Bool), record(PlanRecord)
    var id: Self { self }
}

struct PlanSheetView: View {
    let sheet: PlanSheet
    let studio: PlanStudio
    let currency: String
    let example: MessageExample
    /// The plan as it was when the sheet opened. A step that is removed keeps its page until the sheet has left.
    @State private var plan: PlanDraft?
    @Environment(\.dismiss) private var dismiss

    init(sheet: PlanSheet, studio: PlanStudio, currency: String, example: MessageExample) {
        self.sheet = sheet
        self.studio = studio
        self.currency = currency
        self.example = example
        _plan = State(initialValue: studio.plan)
    }

    var body: some View {
        NavigationStack {
            if let plan { content(plan).sheetClose { dismiss() } }
        }
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder private func content(_ plan: PlanDraft) -> some View {
        switch sheet {
        case .folders: ScopeForm(studio: studio, folders: true)
        case .clients: ScopeForm(studio: studio, folders: false)
        case .check: CheckForm(studio: studio, plan: plan)
        case .afterPaid: AfterPaid(studio: studio, plan: plan)
        case .afterAnswer: AfterAnswer(studio: studio, plan: plan)
        case .starters: StarterChooser(studio: studio)
        case .details: PlanDetails(studio: studio, plan: plan)
        case .add(let place): StepChooser(studio: studio, plan: plan, place: min(place, plan.rule.steps.count))
        case .outcome(let paid): OutcomeTest(studio: studio, paid: paid)
        case .record(let record): RecordText(record: record)
        case .step(let key):
            if let index = plan.index(of: key) {
                StepForm(studio: studio, plan: plan, index: index, currency: currency, example: example)
            }
        }
    }
}

/// The end of a form that changes the plan. Nothing in it can send a message.
struct PlanSave: View {
    var ready = true
    let save: () -> Void

    var body: some View {
        VStack(spacing: 10) {
            Text("Draft only. No messages will be sent.").vayadFont(.footnote).foregroundStyle(Look.muted)
            Button(action: save) { Text("Save changes").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary).disabled(!ready)
        }
        .frame(maxWidth: .infinity).padding(.top, 4)
    }
}

/// One thing to choose, with its icon and a line that says what it does.
struct PlanChoice: View {
    let icon: VayadIcon.Name
    let label: String
    let hint: String
    var current = false
    let choose: () -> Void
    @Environment(\.isEnabled) private var enabled

    var body: some View {
        Button(action: choose) {
            HStack(spacing: Look.gap) {
                IconTile(icon)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: label).vayadFont(.body, .semibold)
                    Text(verbatim: hint).vayadFont(.subheadline).foregroundStyle(Look.muted)
                }
                .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
                VayadIcon(current ? .check : .forward, size: 18).foregroundStyle(current ? Look.link : Look.muted)
            }
            .padding(.vertical, 6).frame(minHeight: 56).contentShape(Rectangle()).opacity(enabled ? 1 : 0.55)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine).accessibilityAddTraits(current ? .isSelected : [])
    }
}

/// Which invoices and which clients the plan looks after.
private struct ScopeForm: View {
    let studio: PlanStudio
    let folders: Bool
    @State private var all: Bool
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, folders: Bool) {
        self.studio = studio
        self.folders = folders
        _all = State(initialValue: folders ? studio.allFolders : studio.allClients)
    }

    var body: some View {
        SheetForm {
            Text(folders ? "Select folders with issued invoices." : "Choose who to include. Each invoice is counted once.").vayadFont(.subheadline).foregroundStyle(Look.muted)
            Toggle(folders ? "All folders" : "All eligible clients", isOn: $all).vayadFont(.body).frame(minHeight: Look.control)
            if !all {
                Text(folders ? "No folders available here." : "No clients or groups available here.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            PlanSave {
                if folders { studio.allFolders = all } else { studio.allClients = all }
                dismiss()
            }
        }
        .navigationTitle(folders ? "Invoice folders" : "Choose clients")
        .presentationDetents([.medium, .large])
    }
}

/// The checks the service always makes, and the one number that belongs to them.
private struct CheckForm: View {
    let studio: PlanStudio
    let plan: PlanDraft
    @State private var limit: Int?
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, plan: PlanDraft) {
        self.studio = studio
        self.plan = plan
        _limit = State(initialValue: plan.rule.policy.max_sends)
    }

    var body: some View {
        SheetForm {
            Text("Verified full payment ends collection. A recorded reply, dispute or pending proof needs review. A payment claim alone cannot settle an invoice. Partial payments reduce the outstanding amount.").vayadFont(.body)
            CountField(name: "Maximum sends, including courtesy", range: 1...10, value: $limit)
            Text("The service makes these checks before every message. Tap a step to add checks of your own.").vayadFont(.footnote).foregroundStyle(Look.muted)
            PlanSave(ready: limit != nil) {
                var next = plan
                if let limit { next.rule.policy.max_sends = limit }
                studio.change(next)
                dismiss()
            }
        }
        .navigationTitle("Check payment & replies")
    }
}

/// Follow one outcome on the map. Only the preview changes: a pretended payment never touches a real invoice.
private struct OutcomeTest: View {
    let studio: PlanStudio
    let paid: Bool
    @State private var reason: PlanScenario
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, paid: Bool) {
        self.studio = studio
        self.paid = paid
        _reason = State(initialValue: paid ? .paid : PlanScenario.reviews.contains(studio.scenario) ? studio.scenario : .reply)
    }

    var body: some View {
        SheetForm {
            if paid {
                Text("Verified payment clears the balance and stops collection reminders. A partial payment leaves the remaining amount due.").vayadFont(.body)
            } else {
                ChoiceField(name: "Reason for review", choices: PlanScenario.reviews, current: reason, label: \.label) { reason = $0 }
                Text("Hold reminders while you review this invoice. A reply or receipt alone cannot mark it paid.").vayadFont(.body)
            }
            Text("Preview only. This won’t change invoices or send messages.").vayadFont(.footnote).foregroundStyle(Look.muted)
            Button {
                studio.scenario = reason
                dismiss()
            } label: { Text("Test this path").frame(maxWidth: .infinity) }
            .buttonStyle(.vayadPrimary)
        }
        .navigationTitle(paid ? "Paid in full" : "Needs review")
        .presentationDetents([.medium, .large])
    }
}

/// What is on record after the reminders.
enum PlanRecord: CaseIterable, Hashable {
    case finish, daySeven, dayThirty, sms

    var icon: VayadIcon.Name {
        switch self {
        case .finish: .checkAll
        case .daySeven, .dayThirty: .receipt
        case .sms: .phone
        }
    }
    var title: LocalizedStringKey {
        switch self {
        case .finish: "Finish or review"
        case .daySeven: "Day 7 profile"
        case .dayThirty: "Day 30 profile"
        case .sms: "No response after three attempts?"
        }
    }
    var hint: String {
        switch self {
        case .finish: String(localized: "Settlement and reply checks")
        case .daySeven, .dayThirty: String(localized: "View recorded activity")
        case .sms: String(localized: "Owner SMS unavailable")
        }
    }
    fileprivate var text: LocalizedStringKey {
        switch self {
        case .finish: "Verified settlement closes the balance. A reply goes to review while an amount remains unpaid. Delivery, payments and collection history stay separate."
        case .daySeven: "Sign in to a business workspace to see day 7 records. A missing reply does not confirm email delivery."
        case .dayThirty: "Sign in to a business workspace to see day 30 records. A missing reply does not confirm email delivery."
        case .sms: "The courtesy message is excluded. Attempts fall on the due date, day 7 and day 30. Owner SMS requires a verified phone, confirmed policy and an approved provider."
        }
    }
}

private struct RecordText: View {
    let record: PlanRecord

    var body: some View {
        SheetForm {
            Text(record.text).vayadFont(.body)
            if record == .sms { Toggle("Notify by SMS", isOn: .constant(false)).vayadFont(.body).disabled(true) }
        }
        .navigationTitle(record.title)
        .presentationDetents([.medium, .large])
    }
}

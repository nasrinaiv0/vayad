import SwiftUI

/// One reminder of a plan: its day, its app and its words, with the message as the client reads it.
struct ReminderLinePage: View {
    let estimate: ClientProfile.Estimate
    let client: ClientCard
    let sender: MessageSender
    /// The changed line, or nil when it is removed.
    let change: (ReminderDraft.Line?) -> Void
    @State private var line: ReminderDraft.Line
    @State private var removed = false
    @Environment(\.dismiss) private var dismiss

    init(line: ReminderDraft.Line, estimate: ClientProfile.Estimate, client: ClientCard, sender: MessageSender,
         change: @escaping (ReminderDraft.Line?) -> Void) {
        self.estimate = estimate
        self.client = client
        self.sender = sender
        self.change = change
        _line = State(initialValue: line)
    }

    var body: some View {
        SheetForm {
            DatePicker("Day", selection: day, in: days, displayedComponents: .date)
                .vayadFont(.body).environment(\.timeZone, .gmt).frame(minHeight: Look.control)
            ChoiceField(name: "Send in", choices: MessagePlan.App.allCases, current: line.app, label: \.label) { line.app = $0 }
            NamedField(name: "Message", note: Text("The amount, the due date and your payment details are added for you.")) {
                TextField("Message", text: words, axis: .vertical).lineLimit(4...12).padding(.vertical, 12)
            }
            VStack(alignment: .leading, spacing: 6) {
                Text("What your client reads").vayadFont(.subheadline, .medium).foregroundStyle(Look.inkSoft)
                MessagePreview(way: SendWay(line.app, to: client, text: text.full, short: text.short(), subject: ""), whole: text.full)
            }
            Button("Remove this reminder") {
                removed = true
                dismiss()
            }
            .buttonStyle(.vayadQuiet)
        }
        .innerPage("Reminder")
        .onChange(of: line) { change(line) }
        // Its row in the plan opened this page, so the row goes after the page has closed.
        .onDisappear { if removed { change(nil) } }
    }

    private var text: ReminderText {
        ReminderText(words: line.words, business: sender.name, label: estimate.number.flatMap { $0.isEmpty ? nil : $0 } ?? String(localized: "Estimate"),
                     currency: estimate.currency, balance: estimate.balance, dueDate: estimate.due_date, payments: sender.payments)
    }

    private var words: Binding<String> {
        Binding(get: { line.words }, set: { line.words = String(String.UnicodeScalarView($0.unicodeScalars.prefix(ReminderDraft.longest))) })
    }

    /// A reminder has a day and no time, so the picker works in one fixed time zone.
    private var day: Binding<Date> {
        Binding(get: { Dates.day(line.day) ?? Date() }, set: { line.day = Dates.today($0, in: .gmt) })
    }

    private var days: ClosedRange<Date> {
        let today = Dates.day(Dates.today()) ?? Date()
        return today...today.addingTimeInterval(730 * 86_400)
    }
}

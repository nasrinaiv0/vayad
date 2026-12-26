import SwiftUI

/// What repeats, how often, and from which day.
struct RecurringForm: View {
    @Environment(NativeAccount.self) private var account
    let desk: RecurringDesk
    let source: UUID?
    let tell: (RecurringAnswer?) -> Void
    @State private var picked: UUID?
    @State private var cadence = RecurringRule.Cadence.monthly
    @State private var day = Date().addingTimeInterval(86_400)
    @State private var zone = TimeZone.current.identifier

    init(desk: RecurringDesk, source: UUID?, tell: @escaping (RecurringAnswer?) -> Void) {
        self.desk = desk
        self.source = source
        self.tell = tell
        _picked = State(initialValue: source)
    }

    /// The choice, while it can still get a schedule.
    private var draft: RecentDraft? { desk.free.first { $0.id == picked } }
    private var place: TimeZone { TimeZone(identifier: zone) ?? .current }

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Vayad copies a saved invoice with new dates. You check it and send it yourself.").vayadFont(.body)
            runner
            if let source, desk.rules.contains(where: { $0.source_draft_id == source }) {
                Text(verbatim: RecurringAnswer.taken.words).vayadFont(.subheadline, .medium).foregroundStyle(Look.inkSoft)
            }
            content
        }
        .frame(maxWidth: .infinity, alignment: .leading).card()
    }

    private var runner: some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            Circle().fill(desk.runnerWorks ? Look.paid : Look.due).frame(width: 8, height: 8)
            Text(desk.runnerWorks ? "Schedules are running." : "Schedules are waiting. They run as soon as the service is back.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var content: some View {
        if !desk.takesNew {
            note("New schedules aren’t available right now. You can pause or cancel the ones you have.")
        } else {
            switch desk.drafts {
            case .loading: LoadingLine(label: "Loading your invoices…")
            case .failed:
                note("Your invoices couldn’t be loaded.")
                Button("Try again") { older() }.buttonStyle(.vayadQuiet)
            case .ready:
                if desk.free.isEmpty {
                    note("Save an invoice that has no schedule yet. Then you can repeat it here.")
                    if desk.hasOlder { Button("Load older invoices") { older() }.buttonStyle(.vayadQuiet) }
                } else { fields }
            }
        }
    }

    private func note(_ words: LocalizedStringKey) -> some View {
        Text(words).vayadFont(.subheadline).foregroundStyle(Look.inkSoft)
    }

    private var fields: some View {
        VStack(alignment: .leading, spacing: 14) {
            NavigationLink { SourceChooser(desk: desk, picked: $picked, older: older) } label: {
                VayadRow(verbatim: String(localized: "Invoice to repeat"), detail: sourceName, icon: .invoice, opens: true)
            }
            .buttonStyle(.plain)
            ChoiceField(name: "Repeats", choices: RecurringRule.Cadence.allCases, current: cadence, label: \.label) { cadence = $0 }
            DatePicker("First run date", selection: $day, in: NewRecurringRule.days(in: place), displayedComponents: .date)
                .vayadFont(.body).environment(\.timeZone, place).frame(minHeight: Look.control)
            NavigationLink { ZoneChooser(zone: $zone) } label: {
                VayadRow(verbatim: String(localized: "Time zone"), detail: zone, icon: .globe, opens: true)
            }
            .buttonStyle(.plain)
            Text("Each copy is made just after midnight in this time zone. After an outage, Vayad makes one copy to catch up.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
            Button("Save schedule", action: save).buttonStyle(.vayadPrimary).disabled(draft == nil || desk.isBusy)
        }
        .onChange(of: zone) {
            // Today can be another day in the new place.
            let days = NewRecurringRule.days(in: place)
            day = min(max(day, days.lowerBound), days.upperBound)
        }
    }

    private var sourceName: String {
        guard let draft else { return String(localized: "Choose a saved invoice") }
        let line = draft.summary?.line ?? ""
        return line.isEmpty ? String(localized: "Saved invoice") : line
    }

    private func older() {
        guard let grant = account.grant else { return }
        Task { await desk.older(account.service, grant) }
    }

    private func save() {
        guard let grant = account.grant, let draft else { return }
        let rule = NewRecurringRule(source_draft_id: draft.id, cadence: cadence, start_date: Dates.today(day, in: place), timezone: zone)
        Task {
            let answer = await desk.save(rule, account.service, grant)
            if answer == .saved { picked = nil }
            tell(answer)
        }
    }
}

/// The saved invoices that can still get a schedule, newest first.
private struct SourceChooser: View {
    let desk: RecurringDesk
    @Binding var picked: UUID?
    let older: () -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        CardPage {
            CardRows(rows: desk.free) { draft in
                Button {
                    picked = draft.id
                    dismiss()
                } label: { SourceRow(row: draft) }
                .buttonStyle(.plain).accessibilityAddTraits(draft.id == picked ? .isSelected : [])
            }
            .card()
            if desk.hasOlder { Button("Load older invoices", action: older).buttonStyle(.vayadQuiet) }
        }
        .innerPage("Invoice to repeat")
    }
}

/// Whose invoice it is, its number and the day it was saved, and its total.
private struct SourceRow: View {
    let row: RecentDraft

    var body: some View {
        let summary = row.summary, day = Dates.long(Dates.saved(row.savedAt)), client = summary?.client ?? "", number = summary?.number ?? ""
        VayadRow(client.isEmpty ? Text("No client yet") : Text(verbatim: client), detail: Text(verbatim: number.isEmpty ? day : "\(number) · \(day)"), icon: .invoice) {
            if let summary { Text(verbatim: Money.format(string: summary.total, currency: row.currency)) }
        }
    }
}

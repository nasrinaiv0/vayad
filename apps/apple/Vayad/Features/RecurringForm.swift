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
            VStack(alignment: .leading, spacing: 6) {
                Text("Vayad prepares a copy of your saved draft with new dates for you to review.").vayadFont(.body)
                Text("Only drafts recur. Automatic email is not enabled.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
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
            Text(desk.runnerWorks ? "Draft runner is available." : "Draft runner is offline. Saved schedules will wait until it returns.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder private var content: some View {
        if !desk.takesNew {
            note("New schedules require complete cloud draft storage. Existing schedules can be paused or cancelled.")
        } else {
            switch desk.drafts {
            case .loading: LoadingLine(label: "Loading saved drafts…")
            case .failed:
                note("Saved drafts could not be loaded.")
                Button("Try again") { older() }.buttonStyle(.vayadQuiet)
            case .ready:
                if desk.free.isEmpty {
                    note("Save a complete unscheduled personal draft in Invoices to create a new schedule.")
                    if desk.hasOlder { Button("Load older drafts") { older() }.buttonStyle(.vayadQuiet) }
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
                VayadRow(verbatim: String(localized: "Source draft"), detail: sourceName, icon: .invoice, opens: true)
            }
            .buttonStyle(.plain)
            ChoiceField(name: "Repeats", choices: RecurringRule.Cadence.allCases, current: cadence, label: \.label) { cadence = $0 }
            DatePicker("First run date", selection: $day, in: NewRecurringRule.days(in: place), displayedComponents: .date)
                .vayadFont(.body).environment(\.timeZone, place).frame(minHeight: Look.control)
            NavigationLink { ZoneChooser(zone: $zone) } label: {
                VayadRow(verbatim: String(localized: "Time zone"), detail: zone, icon: .globe, opens: true)
            }
            .buttonStyle(.plain)
            Text("Runs after midnight in the selected time zone. After an outage, Vayad creates one catch-up draft per schedule.")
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
        guard let draft else { return String(localized: "Choose a saved draft") }
        let line = draft.summary?.line ?? ""
        return line.isEmpty ? String(localized: "Saved draft") : line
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

/// The saved drafts that can still get a schedule, newest first.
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
                } label: { RecentDraftRow(row: draft) }
                .buttonStyle(.plain).accessibilityAddTraits(draft.id == picked ? .isSelected : [])
            }
            .card()
            if desk.hasOlder { Button("Load older drafts", action: older).buttonStyle(.vayadQuiet) }
        }
        .innerPage("Source draft")
    }
}

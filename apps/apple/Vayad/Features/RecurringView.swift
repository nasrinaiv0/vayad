import SwiftUI

/// Recurring invoices: copies of a saved draft on a schedule, for the person to review. Nothing is sent.
struct RecurringView: View {
    @Environment(NativeAccount.self) private var account
    @State private var desk = RecurringDesk()
    @State private var notice: WorkNotice?
    @State private var ending: RecurringRule?
    /// The saved draft that is open in the invoice editor, when the person came from there.
    var source: UUID?

    var body: some View {
        CardPage {
            switch desk.shape {
            case .loading: LoadingRows(label: "Loading schedules").card()
            case .failed:
                ErrorState(message: String(localized: "Recurring draft schedules could not be loaded."), retry: load).card()
            case .ready:
                RecurringForm(desk: desk, source: source, tell: tell)
                SavedSchedules(desk: desk, end: { ending = $0 }, toggle: toggle)
            }
        }
        .innerPage("Recurring invoices")
        .task { await load() }
        .refreshable { await load() }
        .workNotice($notice)
        .alert("Cancel this schedule?", isPresented: isEnding, presenting: ending) { rule in
            Button("Cancel schedule", role: .destructive) { cancel(rule) }
            Button("Keep schedule", role: .cancel) {}
        } message: { _ in Text("This stops future copies. Drafts already created will stay in Invoices.") }
    }

    private var isEnding: Binding<Bool> { Binding(get: { ending != nil }, set: { if !$0 { ending = nil } }) }

    private func load() async {
        if let grant = account.grant { await desk.load(account.service, grant) }
    }

    private func toggle(_ rule: RecurringRule) {
        guard let grant = account.grant else { return }
        Task { tell(await desk.pauseOrResume(rule, account.service, grant)) }
    }

    private func cancel(_ rule: RecurringRule) {
        guard let grant = account.grant else { return }
        Task { tell(await desk.cancel(rule, account.service, grant)) }
    }

    private func tell(_ answer: RecurringAnswer?) {
        if let answer { notice = WorkNotice(verbatim: answer.words, isProblem: answer.isProblem) }
    }
}

/// The schedules that exist, each with its next date.
private struct SavedSchedules: View {
    let desk: RecurringDesk
    let end: (RecurringRule) -> Void
    let toggle: (RecurringRule) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            SectionHeading("Saved schedules")
            if desk.rules.isEmpty { Text("No saved schedules yet").vayadFont(.subheadline).foregroundStyle(Look.muted) }
            CardRows(rows: desk.rules) { rule in row(rule) }
        }
        .card()
    }

    private func row(_ rule: RecurringRule) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            VayadRow(verbatim: name(rule), detail: rule.next(runnerWorks: desk.runnerWorks), icon: .repeating) {
                StatusChip(verbatim: rule.cadence.label, tone: rule.enabled ? .paid : .neutral)
            }
            if let last = rule.last { Text(verbatim: last).vayadFont(.footnote).foregroundStyle(Look.muted) }
            Beside {
                Button(rule.enabled ? "Pause" : "Resume") { toggle(rule) }
                    .buttonStyle(.vayadQuiet).disabled(desk.isBusy || (!rule.enabled && !desk.takesNew))
            } trailing: {
                Button("Cancel schedule") { end(rule) }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
            }
        }
        .padding(.vertical, 4)
    }

    private func name(_ rule: RecurringRule) -> String {
        let line = desk.sources[rule.source_draft_id]?.line ?? ""
        return line.isEmpty ? String(localized: "Saved draft") : line
    }
}

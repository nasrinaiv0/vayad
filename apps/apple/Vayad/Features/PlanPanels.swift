import SwiftUI

/// When every step would run, as calendar leaves with their local time, and the words each message would use.
struct SchedulePanel: View {
    @Bindable var studio: PlanStudio
    let plan: PlanDraft
    let example: MessageExample

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading("Schedule preview") { Text(verbatim: plan.rule.timezone).vayadFont(.footnote).foregroundStyle(Look.muted) }
            VStack(spacing: 4) {
                DatePicker("Issue date", selection: $studio.issue, displayedComponents: .date).frame(minHeight: Look.control)
                DatePicker("Due date", selection: $studio.due, displayedComponents: .date).frame(minHeight: Look.control)
            }
            .vayadFont(.body)
            if let failure = studio.failure { problem(failure) }
            if studio.isChecking { LoadingRows(label: "Preparing preview", count: 2) }
            if let forecast = studio.forecast {
                CardRows(rows: forecast.rows) { row in occurrence(row, forecast) }
            }
            PlanAdvanced(studio: studio, zone: zone)
        }
        .card()
    }

    private var zone: TimeZone { TimeZone(identifier: plan.rule.timezone) ?? .current }

    private func problem(_ failure: PlanStudio.Failure) -> some View {
        Beside {
            Text(verbatim: failure.words).vayadFont(.subheadline, .medium).foregroundStyle(Look.late)
        } trailing: {
            if failure == .unavailable { Button("Try again") { studio.retry() }.buttonStyle(CardLink()) }
        }
        .onAppear { AccessibilityNotification.Announcement(failure.words).post() }
    }

    @ViewBuilder private func occurrence(_ row: AutomationForecast.Row, _ forecast: AutomationForecast) -> some View {
        if plan.rule.steps.indices.contains(row.id) {
            let step = plan.rule.steps[row.id], action = step.mainAction(plan.answer)
            let local = Dates.today(row.date, in: zone), planned = action.sendsEmail && step.channel != .email
            VStack(alignment: .leading, spacing: 0) {
                HStack(alignment: .top, spacing: Look.gap) {
                    DateLeaf(date: row.date, zone: zone)
                    Beside(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: 1) {
                            Text(verbatim: row.name).vayadFont(.body, .medium)
                            Text(verbatim: [AutomationForecast.Row.distance(local, due: Dates.today(studio.due)), planned ? step.channel.label : nil].compactMap { $0 }.joined(separator: " · "))
                                .vayadFont(.footnote).foregroundStyle(Look.muted)
                            if !row.note.isEmpty { Text(verbatim: row.note).vayadFont(.footnote).foregroundStyle(Look.muted) }
                            if planned, !forecast.isReady(step.channel) {
                                Text("Not available yet. Nothing is sent.").vayadFont(.footnote).foregroundStyle(Look.due)
                            }
                        }
                    } trailing: { Text(row.date, format: moment).vayadFont(.subheadline, .semibold).monospacedDigit() }
                }
                .accessibilityElement(children: .combine)
                if action.sendsEmail { MessageWords(action: action, messages: forecast.messages, example: example) }
            }
        }
    }

    private var moment: Date.FormatStyle {
        var style = Date.FormatStyle.dateTime.weekday(.abbreviated).hour().minute()
        style.timeZone = zone
        return style
    }
}

/// A small page of a calendar: the day, and the month under it.
struct DateLeaf: View {
    let date: Date
    var zone = TimeZone.current

    var body: some View {
        VStack(spacing: 0) {
            Text(date, format: style.day()).vayadFont(.headline).monospacedDigit().foregroundStyle(Look.ink)
            Text(date, format: style.month(.abbreviated)).vayadFont(.caption2, .medium).foregroundStyle(Look.muted)
        }
        .frame(minWidth: 42, minHeight: 42)
        .background(Look.raised, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
        .accessibilityElement(children: .combine)
    }

    private var style: Date.FormatStyle {
        var style = Date.FormatStyle.dateTime
        style.timeZone = zone
        return style
    }
}

/// For the few who need them: the moment of approval, and every time as the service keeps it.
private struct PlanAdvanced: View {
    @Bindable var studio: PlanStudio
    let zone: TimeZone

    var body: some View {
        DisclosureGroup {
            VStack(alignment: .leading, spacing: 10) {
                DatePicker("Approval time (UTC)", selection: $studio.approval).environment(\.timeZone, .gmt).vayadFont(.subheadline).frame(minHeight: Look.control)
                ForEach(studio.forecast?.rows ?? []) { row in
                    Beside(alignment: .firstTextBaseline) {
                        Text(verbatim: row.name).vayadFont(.subheadline)
                    } trailing: { Text(verbatim: utc(row.date)).vayadFont(.subheadline).monospacedDigit().foregroundStyle(Look.muted) }
                        .accessibilityElement(children: .combine)
                }
            }
            .padding(.bottom, 4)
        } label: { Text("Advanced").vayadFont(.subheadline).foregroundStyle(Look.muted).frame(minHeight: Look.control) }
        .tint(Look.muted)
    }

    /// The day is said only when it differs from the local one.
    private func utc(_ date: Date) -> String {
        let text = date.ISO8601Format(), day = String(text.prefix(10)), time = String(text.dropFirst(11).prefix(5)) + " UTC"
        return day == Dates.today(date, in: zone) ? time : day + " " + time
    }
}

/// The same plan, asked about one made-up situation. Nothing is sent, and no real invoice changes.
struct DryRunPanel: View {
    @Bindable var studio: PlanStudio
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            SectionHeading("Dry run") { StatusChip("Sends nothing") }
            if typeSize.isAccessibilitySize {
                ChoiceField(name: "Test scenario", showsName: false, choices: PlanScenario.allCases, current: studio.scenario, label: \.label) { studio.scenario = $0 }
            } else {
                Picker("Test scenario", selection: $studio.scenario) {
                    ForEach(PlanScenario.common, id: \.self) { Text(verbatim: $0.label).tag($0) }
                }
                .pickerStyle(.segmented).labelsHidden()
                ChoiceField(name: "Other situations", showsName: false, choices: PlanScenario.others, current: PlanScenario.others.first { $0 == studio.scenario },
                            words: String(localized: "Other situations"), label: \.label) { studio.scenario = $0 }
            }
            if studio.failure != nil {
                Text("Check the schedule above before testing this workflow.").vayadFont(.footnote).foregroundStyle(Look.muted)
            } else {
                Text(verbatim: studio.scenario.guidance).vayadFont(.footnote).foregroundStyle(Look.muted)
            }
            if studio.isChecking { LoadingRows(label: "Running test", count: 2) }
            if let forecast = studio.forecast { CardRows(rows: forecast.rows) { row in result(row) } }
        }
        .card()
    }

    private func result(_ row: AutomationForecast.Row) -> some View {
        let day = studio.plan.flatMap { $0.rule.steps.indices.contains(row.id) ? $0.rule.steps[row.id].profile_checkpoint : nil }
        let detail = [row.branchWords, row.branch == "stopped" ? nil : row.action.label, day.map { String(localized: "Day \($0) activity check") }]
        return VayadRow(verbatim: row.name, detail: detail.compactMap { $0 }.joined(separator: " · ")) { chip(row) }
    }

    private func chip(_ row: AutomationForecast.Row) -> StatusChip {
        if let reason = row.blockWords { return StatusChip(verbatim: String(localized: "Blocked · \(reason)"), tone: .due) }
        return row.wouldSend ? StatusChip("Would send", tone: .paid) : StatusChip("No email")
    }
}

/// What happens after the reminders, folded away until someone wants it.
struct ActivityPanel: View {
    let open: (PlanSheet) -> Void

    var body: some View {
        DisclosureGroup {
            VStack(spacing: 4) {
                ForEach(PlanRecord.allCases, id: \.self) { record in
                    Button { open(.record(record)) } label: {
                        VayadRow(Text(record.title), detail: Text(verbatim: record.hint), icon: record.icon, opens: true)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.top, 8)
        } label: {
            VayadRow("Activity and delivery", detail: "What happens after the reminders", icon: .history)
        }
        .tint(Look.muted).card()
    }
}

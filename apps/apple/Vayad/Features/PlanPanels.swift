import SwiftUI

/// One made-up invoice that goes through the plan: what happens on each day when it is unpaid, paid or answered.
struct PlanTestCard: View {
    @Bindable var studio: PlanStudio

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Beside {
                Text("Test").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            } trailing: { StatusChip("Sends nothing") }
            ChoiceField(name: "What the invoice looks like", choices: PlanTest.allCases, current: studio.test, label: \.label) { studio.test = $0 }
            Text(verbatim: studio.test.words).vayadFont(.footnote).foregroundStyle(Look.muted)
            DatePicker("Due date", selection: $studio.testDue, displayedComponents: .date).vayadFont(.body).frame(minHeight: Look.control)
            CardRows(rows: studio.plan.reminders) { row($0) }
        }
        .card()
    }

    private func row(_ reminder: OwnReminder) -> some View {
        let sends = studio.test.route == .outstanding
        return Beside {
            HStack(spacing: Look.gap) {
                DateLeaf(date: Calendar.current.date(byAdding: .day, value: reminder.day, to: studio.testDue) ?? studio.testDue)
                VStack(alignment: .leading, spacing: 1) {
                    Text(verbatim: AutomationRule.Schedule(offset_days: reminder.day).full).vayadFont(.body, .medium).foregroundStyle(Look.ink)
                    Text(verbatim: reminder.app.label).vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
        } trailing: { StatusChip(verbatim: studio.test.badge, tone: sends ? .paid : .neutral) }
        .accessibilityElement(children: .combine)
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

import SwiftUI

/// The same plan as one list: easier to hear, to read in large text, or when someone just prefers lists.
struct PlanList: View {
    let studio: PlanStudio
    let open: (PlanSheet) -> Void

    var body: some View {
        let steps = PlanShape(studio.plan).steps
        VStack(spacing: 0) {
            end(.folder, "Unpaid invoices", Text("Of the clients you choose")) { open(.invoices) }
            end(.people, "Clients", Text(verbatim: studio.peopleWords)) { open(.clients) }
            ForEach(Array(steps.enumerated()), id: \.element.id) { place, item in
                add("Add a reminder before “\(item.step.schedule.short)”") { studio.add(at: item.index) }
                row(item, number: place + 1, last: place == steps.count - 1)
            }
            add("Add a reminder at the end") { studio.add(at: steps.count) }
            end(.checkCircle, "Paid in full", Text("Reminders stop.")) { open(.info(.paid)) }
            end(.message, "Needs review", Text("You read the answer, then pause or continue.")) { open(.info(.review)) }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Reminders in order")
    }

    private func end(_ icon: VayadIcon.Name, _ name: LocalizedStringKey, _ detail: Text, action: @escaping () -> Void) -> some View {
        Button(action: action) { VayadRow(Text(name), detail: detail, icon: icon, opens: true).padding(.vertical, 6) }.buttonStyle(.plain)
    }

    private func add(_ name: LocalizedStringResource, action: @escaping () -> Void) -> some View {
        HStack(spacing: 0) {
            MapPlus(name, action: action)
            Rectangle().fill(Look.hairline).frame(height: 1)
        }
    }

    private func row(_ item: PlanShape.Item, number: Int, last: Bool) -> some View {
        let day = item.step.schedule.full
        return HStack(alignment: .top, spacing: 0) {
            Button { open(.step(item.id)) } label: {
                HStack(alignment: .top, spacing: Look.gap) {
                    Text(verbatim: number.formatted()).vayadFont(.subheadline, .semibold).monospacedDigit().foregroundStyle(Look.link)
                        .frame(minWidth: 40, minHeight: 40).background(Look.raised, in: Circle())
                        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(verbatim: day).vayadFont(.body, .semibold).foregroundStyle(Look.ink)
                        Text(verbatim: item.step.channel.label).vayadFont(.footnote).foregroundStyle(Look.muted)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
                }
                .padding(.vertical, 6).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Menu { commands(item, first: number == 1, last: last) } label: {
                VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityLabel(Text("Change the reminder \(day)"))
        }
        .contextMenu { commands(item, first: number == 1, last: last) }
    }

    private func commands(_ item: PlanShape.Item, first: Bool, last: Bool) -> StepCommands {
        StepCommands(first: first, last: last) { studio.run($0, on: item.id) }
    }
}

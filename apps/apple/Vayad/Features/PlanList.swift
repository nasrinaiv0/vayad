import SwiftUI

/// The same plan as one list: easier to hear, to read in large text, or when someone just prefers lists.
struct PlanList: View {
    let plan: PlanDraft
    let problems: [Int?: [String]]
    let allFolders: Bool
    let allClients: Bool
    let open: (PlanSheet) -> Void
    let run: (PlanStudio.Command, Int) -> Void

    var body: some View {
        let shape = PlanShape(plan), steps = shape.steps
        VStack(spacing: 0) {
            end(.folder, "Invoice folders", allFolders ? "All folders" : "Not chosen yet") { open(.folders) }
            end(.people, "Clients and groups", allClients ? "All eligible clients" : "Not chosen yet") { open(.clients) }
            ForEach(Array(steps.enumerated()), id: \.element.id) { place, item in
                add(place == 0 ? "Add a first step" : "Add a step before \(item.step.name)") { open(.add(item.index)) }
                row(item, number: place + 1, last: place == steps.count - 1, answer: shape.answer)
            }
            add("Add a step at the end") { open(.add(steps.count)) }
            end(.checkCircle, "Paid in full", shape.thanks ? "Reminders stop. The client gets a thank-you." : "Reminders stop.") { open(.afterPaid) }
            end(.message, "Needs review", held(shape.answer)) { open(.afterAnswer) }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Steps in order")
    }

    private func held(_ answer: AutomationRule.Action?) -> LocalizedStringKey {
        answer.map { "Reminders are held. Then: \($0.label)" } ?? "Reminders are held."
    }

    private func end(_ icon: VayadIcon.Name, _ name: LocalizedStringKey, _ detail: LocalizedStringKey, action: @escaping () -> Void) -> some View {
        Button(action: action) { VayadRow(name, detail: detail, icon: icon, opens: true).padding(.vertical, 6) }.buttonStyle(.plain)
    }

    private func add(_ name: LocalizedStringResource, action: @escaping () -> Void) -> some View {
        HStack(spacing: 0) {
            MapPlus(name, action: action)
            Rectangle().fill(Look.hairline).frame(height: 1)
        }
    }

    private func row(_ item: PlanShape.Item, number: Int, last: Bool, answer: AutomationRule.Action?) -> some View {
        HStack(alignment: .top, spacing: 0) {
            Button { open(.step(item.id)) } label: {
                HStack(alignment: .top, spacing: Look.gap) {
                    Text(verbatim: number.formatted()).vayadFont(.subheadline, .semibold).monospacedDigit().foregroundStyle(Look.link)
                        .frame(minWidth: 40, minHeight: 40).background(Look.raised, in: Circle())
                        .dynamicTypeSize(...DynamicTypeSize.accessibility1)
                    StepWords(item: item, answer: answer, problems: problems[item.index] ?? [])
                }
                .padding(.vertical, 6).contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            Menu { StepCommands(first: number == 1, last: last) { run($0, item.id) } } label: {
                VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(width: Look.control, height: Look.control).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityLabel(Text("Change \(item.step.name)"))
        }
        .contextMenu { StepCommands(first: number == 1, last: last) { run($0, item.id) } }
    }
}

private struct StepWords: View {
    let item: PlanShape.Item
    let answer: AutomationRule.Action?
    let problems: [String]

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(verbatim: item.step.name).vayadFont(.body, .semibold).foregroundStyle(Look.ink)
            Text(verbatim: detail).vayadFont(.footnote).foregroundStyle(Look.muted)
            ForEach(Array(item.branches.enumerated()), id: \.offset) { index, branch in
                let does = [branch.when.map { $0.short }, branch.action.label].compactMap { $0 }.joined(separator: ": ")
                HStack(alignment: .firstTextBaseline, spacing: 5) {
                    Text(verbatim: branch.word(index)).vayadFont(.footnote, .semibold).foregroundStyle(Look.link)
                    Text(verbatim: does).vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            ForEach(problems, id: \.self) { Text(verbatim: $0).vayadFont(.footnote, .medium).foregroundStyle(Look.late) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
    }

    private var detail: String {
        let schedule = item.step.schedule
        return [schedule.full, schedule.local_time, item.branches.isEmpty ? item.step.mainAction(answer).label : nil,
                item.step.sendsMessage && item.step.channel != .email ? item.step.channel.label : nil].compactMap { $0 }.joined(separator: " · ")
    }
}

import SwiftUI

/// Everything about the plan that isn't one step: its name, its clock and its limits.
struct PlanDetails: View {
    let studio: PlanStudio
    let plan: PlanDraft
    @State private var rule: AutomationRule
    @State private var messages: Int?
    @State private var spacing: Int?
    @State private var grace: Int?
    @Environment(\.dismiss) private var dismiss

    init(studio: PlanStudio, plan: PlanDraft) {
        self.studio = studio
        self.plan = plan
        _rule = State(initialValue: plan.rule)
        _messages = State(initialValue: plan.rule.policy.max_sends)
        _spacing = State(initialValue: plan.rule.policy.min_spacing_hours)
        _grace = State(initialValue: plan.rule.policy.missed_run_grace_hours)
    }

    private var name: String { rule.name.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        SheetForm {
            NamedField(name: "Workflow name", problem: name.isEmpty ? Text("Give this workflow a name.") : nil) {
                TextField("Workflow name", text: Binding(get: { rule.name }, set: { rule.name = String($0.prefix(80)) }))
            }
            NavigationLink { ZoneChooser(zone: $rule.timezone) } label: {
                VayadRow(verbatim: String(localized: "Time zone"), detail: rule.timezone, icon: .globe, opens: true)
            }
            .buttonStyle(.plain)
            CountField(name: "Maximum messages", range: 1...10, value: $messages)
            CountField(name: "Hours between steps", range: 20...336, value: $spacing)
            CountField(name: "Hours to catch up a missed step", range: 0...72, value: $grace)
            toggles
            PlanSave(ready: !name.isEmpty && messages != nil && spacing != nil && grace != nil, save: save)
        }
        .navigationTitle("Plan details")
    }

    private var toggles: some View {
        VStack(spacing: 4) {
            Toggle("Business days only", isOn: $rule.policy.business_days_only).frame(minHeight: Look.control)
            Toggle("Quiet hours 21:00–08:00", isOn: Binding(get: { rule.policy.quiet_hours != nil }, set: { rule.policy.quiet_hours = $0 ? .init(start: "21:00", end: "08:00") : nil }))
                .frame(minHeight: Look.control)
            Toggle("Include my business email", isOn: $rule.policy.include_owner_email).frame(minHeight: Look.control)
            Toggle("Include my business phone", isOn: $rule.policy.include_owner_phone).frame(minHeight: Look.control)
            Toggle("Include secure payment link and QR", isOn: $rule.policy.include_payment_link).frame(minHeight: Look.control)
            Toggle("Thank the client when paid", isOn: $rule.policy.acknowledge_payment).frame(minHeight: Look.control)
        }
        .vayadFont(.body)
    }

    private func save() {
        guard let messages, let spacing, let grace else { return }
        var next = plan
        next.rule = rule
        next.rule.name = name
        next.rule.policy.max_sends = messages
        next.rule.policy.min_spacing_hours = spacing
        next.rule.policy.missed_run_grace_hours = grace
        studio.change(next)
        dismiss()
    }
}

/// Every time zone this device knows, with the common business ones first.
private struct ZoneChooser: View {
    @Binding var zone: String
    @State private var search = ""
    @Environment(\.dismiss) private var dismiss

    private static let common = ["Asia/Manila", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "America/New_York", "America/Los_Angeles", "UTC"]
    private static let all = common + TimeZone.knownTimeZoneIdentifiers.filter { !common.contains($0) }

    private var shown: [String] {
        let words = search.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "_")
        return words.isEmpty ? Self.all : Self.all.filter { $0.localizedCaseInsensitiveContains(words) }
    }

    var body: some View {
        List {
            ForEach(shown, id: \.self) { name in
                Button {
                    zone = name
                    dismiss()
                } label: {
                    HStack {
                        Text(verbatim: name.replacingOccurrences(of: "_", with: " ")).vayadFont(.body).foregroundStyle(Look.ink)
                        Spacer()
                        if name == zone { VayadIcon(.check, size: 18).foregroundStyle(Look.link) }
                    }
                }
                .accessibilityAddTraits(name == zone ? .isSelected : [])
            }
            if shown.isEmpty { Text("No time zone matches.").vayadFont(.subheadline).foregroundStyle(Look.muted) }
        }
        .searchable(text: $search, prompt: "Find a time zone")
        .innerPage("Time zone")
    }
}

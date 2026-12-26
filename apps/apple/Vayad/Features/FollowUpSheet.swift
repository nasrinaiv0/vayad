import SwiftUI

/// One follow-up: what happened, and the one thing to do next. Removing asks first.
struct FollowUpSheet: View {
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    let item: FollowUps.Item
    let desk: FollowUpDesk
    @State private var removing = false
    @State private var problem: String?

    var body: some View {
        NavigationStack {
            SheetForm {
                Text(verbatim: item.summary.words).vayadFont(.body, .medium)
                VStack(spacing: 0) {
                    ForEach(item.facts, id: \.name) { fact in
                        Beside(alignment: .firstTextBaseline) {
                            Text(verbatim: fact.name).vayadFont(.subheadline).foregroundStyle(Look.muted)
                        } trailing: { Text(verbatim: fact.value).vayadFont(.subheadline, .medium).multilineTextAlignment(.trailing) }
                        .frame(minHeight: Look.control).accessibilityElement(children: .combine)
                        Divider().overlay(Look.hairline)
                    }
                }
                Button("Remove") { removing = true }.buttonStyle(.vayadQuiet).disabled(desk.isBusy)
                if item.status == .paused, item.reason != .person {
                    Text(item.reason == .stop ? "They don’t want reminders. Continue only if they told you they changed their mind."
                        : "Read their email first. Continuing ignores everything they sent until now.")
                        .vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            .formFoot(isShown: problem != nil || next != nil) {
                if let problem { Text(verbatim: problem).vayadFont(.subheadline).foregroundStyle(Look.late) }
                if let next {
                    Button { change(next) } label: { Text(next == .pause ? "Pause" : "Continue").frame(maxWidth: .infinity) }
                        .buttonStyle(.vayadPrimary).disabled(desk.isBusy)
                }
            }
            .navigationTitle(Text(verbatim: item.label))
            .sheetClose { dismiss() }
            .alert("Remove this follow-up?", isPresented: $removing) {
                Button("Remove", role: .destructive) { change(.remove) }
                Button("Keep", role: .cancel) {}
            } message: {
                Text(verbatim: String(localized: "Vayad stops reminding \(item.client) and closes their “Choose when to pay” page."))
            }
        }
        .presentationDetents([.medium, .large])
    }

    /// The one thing to do next. A follow-up that ended has none.
    private var next: FollowUpDesk.Change? { item.status == .active ? .pause : item.status == .paused ? .continue : nil }

    private func change(_ change: FollowUpDesk.Change) {
        guard let grant = account.grant else { return }
        problem = nil
        Task {
            problem = await desk.change(item, change, account.service, grant)
            if problem == nil { dismiss() }
        }
    }
}

import SwiftUI

/// The reminders whose day has come, each one tap away from the app it goes through. Vayad sends nothing itself, and a
/// reminder counts as sent only when the person says so.
struct ReadyNotices: View {
    let plans: [MessagePlan]
    let desk: MessageDesk
    /// False on a client's own page, where every row is about them.
    var named = true
    let tell: (WorkNotice) -> Void
    @Environment(NativeAccount.self) private var account
    @State private var outgoing: OutgoingReminder?
    @State private var shown: Shown?

    private struct Shown: Identifiable {
        let id: UUID
        let edits: Bool
    }

    var body: some View {
        NoticeGroup(title: "Ready to send") {
            CardRows(rows: plans) { plan in
                if let step = plan.readyStep { row(plan, step) }
            }
        }
        .sendsReminders($outgoing, desk: desk, tell: tell)
        .sheet(item: $shown) { MessagePlanSheet(id: $0.id, desk: desk, edits: $0.edits, tell: tell).modifier(AppLockPrivacyCover()) }
    }

    private func row(_ plan: MessagePlan, _ planned: MessagePlan.Step) -> some View {
        // With the person's own words, when they wrote some in the sheet.
        let step = desk.readyStep(of: plan) ?? planned
        return ReadyLine(plan: plan, step: step, client: named ? plan.client : nil, way: plan.way(step, in: step.channel, from: desk.sender), isBusy: desk.isBusy, tell: tell) { wish in
            switch wish {
            case .edit: shown = Shown(id: plan.id, edits: true)
            case .otherApp: shown = Shown(id: plan.id, edits: false)
            case .send: outgoing = OutgoingReminder(plan: plan, step: step, app: step.channel)
            case .sent: settle(plan, step, sent: true)
            case .skip: settle(plan, step, sent: false)
            }
        }
    }

    /// The service can't take this back, so it hears of it when Undo is gone.
    private func settle(_ plan: MessagePlan, _ step: MessagePlan.Step, sent: Bool) {
        guard let grant = account.grant else { return }
        let tell = tell
        let undo = desk.putAway(step, of: plan, in: step.channel, sent: sent, account.service, grant) { tell(WorkNotice(verbatim: $0, isProblem: true)) }
        tell(WorkNotice(verbatim: sent ? plan.said(after: step) : String(localized: "Skipped")) { if !undo() { tell(WorkNotice("This is saved already.")) } })
    }
}

/// Who gets it, what it is about, and the button that opens the app. On a phone the button has its own line, so the
/// name keeps the room.
private struct ReadyLine: View {
    enum Wish { case edit, otherApp, send, sent, skip }
    let plan: MessagePlan
    let step: MessagePlan.Step
    /// Nil when the row is named after the invoice.
    let client: ClientCard?
    /// Doesn't open when the app isn't on this device or the client has no address for it. The reminder itself says why.
    let way: SendWay
    let isBusy: Bool
    let tell: (WorkNotice) -> Void
    let act: (Wish) -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        ViewThatFits(in: .horizontal) {
            if !typeSize.isAccessibilitySize {
                HStack(spacing: Look.gap) {
                    person.frame(minWidth: 280, idealWidth: 280, maxWidth: .infinity)
                    button.fixedSize()
                    more
                }
            }
            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 0) {
                    person
                    more
                }
                // Under the words, not under the icon.
                button.padding(.leading, typeSize.isAccessibilitySize ? 0 : 52).padding(.bottom, 4)
            }
        }
    }

    @ViewBuilder private var person: some View {
        let row = VayadRow(verbatim: title, detail: detail, icon: step.channel.icon)
        if let client {
            NavigationLink { ClientProfileView(id: client.id, name: client.name, tell: tell) } label: { row }.buttonStyle(.plain)
        } else { row }
    }

    private var button: some View {
        Button { act(way.opens ? .send : .otherApp) } label: { Text(verbatim: words) }
            .buttonStyle(.vayadQuiet).disabled(isBusy)
            .accessibilityLabel(Text(verbatim: "\(words), \(title)"))
    }

    /// People know what a tap does before they tap.
    private var words: String {
        way.opens ? step.channel.button(paste: way.pastes) : String(localized: "Choose another app")
    }

    private var more: some View {
        Menu {
            Button { act(.edit) } label: { Label("Edit the message", systemSized: .pencil) }
            Button { act(.otherApp) } label: { Label("Choose another app", systemSized: .share) }
            Button { act(.sent) } label: { Label("Mark as sent", systemSized: .check) }
            Button { act(.skip) } label: { Label("Skip this one", systemSized: .forward) }
        } label: {
            VayadIcon(.more, size: 20).foregroundStyle(Look.muted).frame(minWidth: Look.control, minHeight: Look.control).contentShape(Rectangle())
        }
        .menuStyle(.button).buttonStyle(.plain).disabled(isBusy)
        .accessibilityLabel(Text("More for \(title)"))
    }

    private var title: String { client?.name ?? plan.label }

    private var detail: String {
        let amount = Money.format(string: plan.balance, currency: plan.currency), day = Dates.short(plan.due_date)
        let due = plan.due_date < Dates.today() ? String(localized: "\(amount) · was due \(day)") : String(localized: "\(amount) · due \(day)")
        return client == nil ? due : [plan.label, due].joined(separator: " · ")
    }
}

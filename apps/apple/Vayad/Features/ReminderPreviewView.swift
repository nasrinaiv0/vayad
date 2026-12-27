import SwiftUI

/// Automation: the reminders that are ready, the follow-ups that run by themselves, and the plan for the reminders a
/// person sends their own clients, as a map or a list. Nothing starts before the person looked at every invoice.
struct ReminderPreviewView: View {
    private enum Page: Hashable { case plans, recurring, history }
    @Environment(NativeAccount.self) private var account
    @State private var page: Page?
    @State private var notice: WorkNotice?
    @State private var desk = MessageDesk()
    /// What the service has. Until it says so, the page doesn't mention it.
    @State private var can: Capabilities?

    var body: some View {
        MainPage("Automation", action: { if account.premium { links } }) {
            if account.premium, let grant = account.grant {
                if can?.completeDrafts == true { ReadyToSend(desk: desk) { notice = $0 }.id(grant.user.id) }
                if can?.followUps == true { FollowUpSection { notice = $0 }.id(grant.user.id) }
                PlanPage(studio: .open(for: grant.user.id), desk: desk, canStart: can?.completeDrafts, notice: $notice).id(grant.user.id)
            } else {
                EmptyState("Automation", text: "Plan payment reminders for your unpaid invoices. Vayad says when each one is ready, and you send it with one tap.",
                           button: "Compare plans") { page = .plans }.card()
            }
        }
        .workNotice($notice)
        .task(id: account.premium) {
            if account.premium, let grant = account.grant, let now = try? await account.service.capabilities(grant) { can = now }
        }
        .navigationDestination(item: $page) { page in
            switch page {
            case .plans: PlanView()
            case .recurring: RecurringView()
            case .history: AutomationHistoryView()
            }
        }
    }

    private var links: some View {
        HStack(spacing: 0) {
            IconButton("Recurring invoices", icon: .calendar) { page = .recurring }
            IconButton("History", icon: .history) { page = .history }
        }
        .foregroundStyle(Look.inkSoft)
    }
}

private struct PlanPage: View {
    let studio: PlanStudio
    let desk: MessageDesk
    /// Nil until the service said what it can do. Starting then says what went wrong, if anything did.
    let canStart: Bool?
    @Binding var notice: WorkNotice?
    @Environment(NativeAccount.self) private var account
    @Environment(\.dynamicTypeSize) private var typeSize
    @State private var sheet: PlanSheet?
    /// Nil until the person chooses. Very large text starts with the list, because a map can't hold it.
    @State private var asList: Bool?

    var body: some View {
        CardColumns {
            PlanCanvas(studio: studio, desk: desk, canStart: canStart,
                       asList: Binding(get: { asList ?? typeSize.isAccessibilitySize }, set: { asList = $0 })) { sheet = $0 }
        } second: {
            if canStart == true { RunningReminders(studio: studio, desk: desk, open: { sheet = $0 }) { notice = $0 } }
            PlanTestCard(studio: studio)
            Text(studio.isKept ? "Your plan is saved on this device." : "This device can’t keep your plan. It resets when you close Vayad.")
                .vayadFont(.footnote).foregroundStyle(Look.muted).multilineTextAlignment(.center).padding(.horizontal, 12)
        }
        .task(id: studio.people) {
            if let grant = account.grant { await studio.readNames(account.service, grant) }
        }
        .onChange(of: studio.note) { tell() }
        .sheet(item: $sheet) { item in
            PlanSheetView(sheet: item, studio: studio, desk: desk).modifier(AppLockPrivacyCover())
        }
    }

    /// The studio says what changed. The page shows it once, with a way back.
    private func tell() {
        guard let note = studio.note else { return }
        notice = WorkNotice(verbatim: note.words, isProblem: !note.canUndo, undo: note.canUndo ? { studio.undo() } : nil)
        studio.dismissNote()
    }
}

/// The card with the map or the list, the button that starts it, and the tools that belong to both.
private struct PlanCanvas: View {
    let studio: PlanStudio
    let desk: MessageDesk
    let canStart: Bool?
    @Binding var asList: Bool
    let open: (PlanSheet) -> Void
    @State private var replay = 0

    var body: some View {
        VStack(spacing: 14) {
            head
            if asList {
                PlanList(studio: studio, open: open)
            } else {
                PlanMap(studio: studio, replay: replay, open: open)
                    // The map reaches the edges of the card, so that a wide plan can slide under them.
                    .padding(.horizontal, -Look.cardPadding)
            }
            tools
            if studio.test != .unpaid { traced }
        }
        .padding(Look.cardPadding)
        .background { PlanDots().clipShape(Look.card) }
        .background(Look.surface.opacity(0.55), in: Look.card)
        .overlay { Look.card.strokeBorder(Look.hairline) }
        .clipShape(Look.card)
    }

    private var head: some View {
        VStack(alignment: .leading, spacing: 12) {
            Beside {
                Text("Payment reminders").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            } trailing: {
                if let state = desk.runningState { StatusChip(verbatim: state.words, tone: state.tone) }
            }
            Button { open(.start) } label: { Text("Start reminders").frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(canStart == false)
            if canStart == false {
                Text("Reminders can’t start right now. Try again later.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
    }

    private var traced: some View {
        Button { studio.test = .unpaid } label: {
            HStack(spacing: 6) {
                Text(verbatim: studio.test.label).vayadFont(.footnote, .semibold)
                VayadIcon(.close, size: 15)
            }
            .foregroundStyle(Look.ink).padding(.horizontal, 14).frame(minHeight: Look.control)
            .background(Look.raised, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityLabel(Text("End the test: \(studio.test.label)"))
    }

    private var tools: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 0) {
                flow
                Spacer(minLength: 0)
                buttons
            }
            VStack(spacing: 4) {
                flow
                HStack(spacing: 0) { buttons }
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Plan tools")
    }

    private var flow: some View {
        let name = studio.plan.flow?.label ?? String(localized: "Your own flow")
        return Button { open(.flows) } label: {
            HStack(spacing: 6) {
                Text(verbatim: name).vayadFont(.subheadline, .semibold)
                VayadIcon(.chevronDown, size: 16)
            }
            .foregroundStyle(Look.ink).padding(.horizontal, 14).frame(minHeight: Look.control)
            .background(Look.raised, in: Capsule()).contentShape(Capsule())
        }
        .buttonStyle(.plain).accessibilityLabel("Ready-made flows").accessibilityValue(Text(verbatim: name))
    }

    @ViewBuilder private var buttons: some View {
        if !asList { IconButton("Run test", icon: .play) { replay += 1 } }
        IconButton(asList ? "Show as map" : "Show as list", icon: asList ? .workflow : .list) { asList.toggle() }
        IconButton("Undo", icon: .undo) { studio.undo() }.disabled(!studio.canUndo)
        IconButton("Redo", icon: .redo) { studio.redo() }.disabled(!studio.canRedo)
    }
}

/// The quiet dots under the map.
private struct PlanDots: View {
    var body: some View {
        Canvas { context, size in
            var dots = Path()
            for x in stride(from: CGFloat(9), to: size.width, by: 18) {
                for y in stride(from: CGFloat(9), to: size.height, by: 18) { dots.addEllipse(in: CGRect(x: x, y: y, width: 1.6, height: 1.6)) }
            }
            context.fill(dots, with: .color(Look.hairlineStrong.opacity(0.7)))
        }
        .background(Look.canvas).accessibilityHidden(true)
    }
}

extension MessageDesk {
    /// Whether reminders run. While that isn't known, it says nothing.
    var runningState: (words: String, tone: Tone)? {
        guard shape == .ready else { return nil }
        let running = plans.filter { $0.state == .running }.count
        if running == 1 { return (String(localized: "On for 1 invoice"), .paid) }
        if running > 1 { return (String(localized: "On for \(running) invoices"), .paid) }
        return plans.contains { $0.state == .paused } ? (String(localized: "Paused"), .due) : (String(localized: "Off"), .neutral)
    }
}

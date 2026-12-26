import SwiftUI

/// Automation: the reminders a person sends, the follow-ups that run, and a plan for collecting one invoice, as a map
/// or a list. The plan is a preview. Nothing in it sends a message, and a business's shared workflows are not part of it.
struct ReminderPreviewView: View {
    private enum Page: Hashable { case plans, recurring, history }
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @State private var page: Page?
    @State private var notice: WorkNotice?
    /// What the service has. Until it says so, the page doesn't mention it.
    @State private var can: Capabilities?

    var body: some View {
        MainPage("Automation", action: { if account.premium { links } }) {
            if account.premium, let grant = account.grant {
                if can?.completeDrafts == true { ReadyToSend { notice = $0 }.id(grant.user.id) }
                if can?.followUps == true { FollowUpSection { notice = $0 }.id(grant.user.id) }
                PlanPage(studio: .open(for: grant.user.id, issue: draft.issueDate, due: draft.dueDate), notice: $notice).id(grant.user.id)
            } else {
                EmptyState("Automation", text: "Preview scheduled invoices and reminders.", button: "Compare plans") { page = .plans }.card()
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
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dynamicTypeSize) private var typeSize
    let studio: PlanStudio
    @Binding var notice: WorkNotice?
    @State private var sheet: PlanSheet?
    /// Nil until the person chooses. Very large text starts with the list, because a map can't hold it.
    @State private var asList: Bool?

    var body: some View {
        Group {
            switch studio.shape {
            case .loading: LoadingRows(label: "Loading reminders").card()
            case .failed: ErrorState(message: String(localized: "Could not load the collection schedule.")) { await load() }.card()
            case .ready: if let plan = studio.plan { ready(plan) }
            }
        }
        .task { await load() }
        .task(id: studio.query) {
            if let grant = account.grant { await studio.check(account.service, grant) }
        }
        .onChange(of: studio.note) { tell() }
        .sheet(item: $sheet) { item in
            PlanSheetView(sheet: item, studio: studio, currency: draft.currency, example: example).modifier(AppLockPrivacyCover())
        }
    }

    private func ready(_ plan: PlanDraft) -> some View {
        CardColumns {
            PlanCanvas(studio: studio, plan: plan, asList: Binding(get: { asList ?? typeSize.isAccessibilitySize }, set: { asList = $0 })) { sheet = $0 }
        } second: {
            ActivityPanel { sheet = $0 }
            SchedulePanel(studio: studio, plan: plan, example: example)
            DryRunPanel(studio: studio)
            Button { sheet = .details } label: {
                VayadRow(verbatim: String(localized: "Details"), detail: plan.rule.name + " · " + plan.rule.timezone, icon: .sliders, opens: true)
            }
            .buttonStyle(.plain).card()
            Text("Preview only. This plan doesn’t send reminders yet. This preview resets when you close Vayad.")
                .vayadFont(.footnote).foregroundStyle(Look.muted).multilineTextAlignment(.center).padding(.horizontal, 12)
        }
    }

    private func load() async {
        if let grant = account.grant { await studio.load(account.service, grant) }
    }

    /// The studio says what changed. The page shows it once, with a way back.
    private func tell() {
        guard let note = studio.note else { return }
        notice = WorkNotice(verbatim: note.words, isProblem: !note.canUndo, undo: note.canUndo ? { studio.undo() } : nil)
        studio.dismissNote()
    }

    private var example: MessageExample {
        let name = draft.senderName.trimmingCharacters(in: .whitespacesAndNewlines)
        return MessageExample(business: name.isEmpty ? "NasrinAI Software Development" : name, due: Dates.long(Dates.today(studio.due)),
                              amount: Money.format(minor: studio.scenario.facts.outstanding_minor, currency: draft.currency))
    }
}

/// The card with the map or the list, and the tools that belong to both.
private struct PlanCanvas: View {
    let studio: PlanStudio
    let plan: PlanDraft
    @Binding var asList: Bool
    let open: (PlanSheet) -> Void
    @State private var replay = 0

    var body: some View {
        VStack(spacing: 14) {
            Beside {
                Text(verbatim: plan.rule.name).vayadFont(.title3).accessibilityAddTraits(.isHeader)
            } trailing: { StatusChip("Preview only", tone: .accent) }
            if asList {
                PlanList(plan: plan, problems: studio.problems, allFolders: studio.allFolders, allClients: studio.allClients, open: open) { studio.run($0, on: $1) }
            } else {
                PlanMap(plan: plan, forecast: studio.forecast, problems: Set(studio.problems.keys.compactMap { $0 }), allFolders: studio.allFolders,
                        allClients: studio.allClients, replay: replay, open: open) { studio.run($0, on: $1) }
                    // The map reaches the edges of the card, so that a wide plan can slide under them.
                    .padding(.horizontal, -Look.cardPadding)
            }
            ForEach(studio.problems[nil] ?? [], id: \.self) {
                Text(verbatim: $0).vayadFont(.footnote, .medium).foregroundStyle(Look.late)
            }
            tools
            status
        }
        .padding(Look.cardPadding)
        .background { PlanDots().clipShape(Look.card) }
        .background(Look.surface.opacity(0.55), in: Look.card)
        .overlay { Look.card.strokeBorder(Look.hairline) }
        .clipShape(Look.card)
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
        let name = studio.starter?.id.label ?? String(localized: "Your own flow")
        return Button { open(.starters) } label: {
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
        if !asList { IconButton("Run test", icon: .play) { replay += 1 }.disabled(studio.forecast == nil) }
        IconButton(asList ? "Show as map" : "Show as list", icon: asList ? .workflow : .list) { asList.toggle() }
        IconButton("Undo", icon: .undo) { studio.undo() }.disabled(!studio.canUndo)
        IconButton("Redo", icon: .redo) { studio.redo() }.disabled(!studio.canRedo)
    }

    private var status: some View {
        HStack(alignment: .top, spacing: 8) {
            VayadIcon(.shieldCheck, size: 16)
            VStack(alignment: .leading, spacing: 1) {
                if studio.isChecking { Text("Checking schedule…") }
                else if studio.failure != nil { Text("Check the schedule below") }
                else { Text("\(studio.scenario.label) preview") }
                Text("No live messages are sent.")
            }
            .vayadFont(.footnote)
        }
        .foregroundStyle(Look.muted).accessibilityElement(children: .combine)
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

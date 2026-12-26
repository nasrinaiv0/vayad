import SwiftUI

/// A step with checks of its own fans out: If, Else if, Else.
struct PlanBranches: View {
    let item: PlanShape.Item
    let full: (Int) -> Bool
    let open: (PlanSheet) -> Void

    var body: some View {
        if item.branches.isEmpty { Color.clear.frame(height: 0) } else {
            ShareRow(shares: item.branches.map { _ in 1 }) {
                ForEach(Array(item.branches.enumerated()), id: \.offset) { index, branch in
                    Button { open(.step(item.id)) } label: {
                        VStack(spacing: 3) {
                            Text(verbatim: branch.word(index)).vayadFont(.caption2, .semibold).foregroundStyle(full(index) ? Look.surface : Look.link)
                                .padding(.horizontal, 7).padding(.vertical, 1)
                                .background(full(index) ? Look.link : Look.link.opacity(0.13), in: Capsule())
                            Text(verbatim: branch.when?.short ?? String(localized: "No match")).vayadFont(.caption, .semibold)
                            Text(verbatim: branch.action.short).vayadFont(.caption2).foregroundStyle(Look.muted)
                        }
                        .padding(.horizontal, 2).padding(.vertical, 8).frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
                    }
                    .buttonStyle(MapCard())
                    .mapBox(.branch(item.id, index)).padding(.horizontal, 3)
                    .accessibilityElement(children: .combine)
                }
            }
            .padding(.top, 24)
            .accessibilityElement(children: .contain).accessibilityLabel(Text("Checks in \(item.step.name)"))
        }
    }
}

/// Who the plan looks after.
struct PlanPeople: View {
    let all: Bool
    let full: (Int) -> Bool
    let open: () -> Void

    var body: some View {
        ShareRow(shares: all ? [1, 1] : [1, 1, 1]) {
            if all {
                card(0, "All eligible clients", .people)
                card(1, "Edit", .plus)
            } else {
                card(0, "Clients", .personAdd)
                card(1, "Groups", .people)
                card(2, "All clients", .checklist)
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Clients and groups")
    }

    private func card(_ index: Int, _ name: LocalizedStringKey, _ icon: VayadIcon.Name) -> some View {
        Button(action: open) {
            VStack(spacing: 4) {
                FillCircle(icon: icon, full: full(index))
                Text(name).vayadFont(.footnote, .semibold)
            }
            .padding(.horizontal, 4).padding(.vertical, 10).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .buttonStyle(MapCard()).mapBox(.person(index)).padding(.horizontal, 4)
    }
}

/// Where an invoice ends up, and what follows.
struct PlanOutcomes: View {
    let shape: PlanShape
    let route: AutomationRule.Route?
    let rows: [AutomationForecast.Row]
    let problems: Set<Int>
    let full: (MapBox) -> Bool
    let open: (PlanSheet) -> Void
    let run: (PlanStudio.Command, Int) -> Void

    var body: some View {
        let shares = [1, 1, shape.lastWidth]
        VStack(spacing: 0) {
            ShareRow(shares: shares) {
                card(.paid, .checkCircle, Look.paid, "Paid in full", String(localized: "Stop"), .paid) { open(.outcome(paid: true)) }
                card(.answered, .message, Look.due, "Needs review", String(localized: "Hold"), .review) { open(.outcome(paid: false)) }
                due
            }
            ShareRow(shares: shares) {
                end(shape.thanks ? String(localized: "Thank them") : nil, .care, .afterPaid, "Add a step after Paid in full", .afterPaid)
                end(shape.answer?.short, .bellRing, .afterAnswer, "Add a step after Needs review", .afterAnswer)
                chain
            }
        }
    }

    private func card(_ box: MapBox, _ icon: VayadIcon.Name, _ tone: Color, _ name: LocalizedStringKey, _ hint: String, _ path: AutomationRule.Route,
                      does: String? = nil, problem: Bool = false, action: @escaping () -> Void) -> some View {
        let now = route == path && full(box)
        return Button(action: action) {
            VStack(spacing: 6) {
                FillCircle(icon: problem ? .alertTriangle : icon, tone: problem ? Look.late : tone, side: 36, full: now)
                Text(name).vayadFont(.footnote, .semibold)
                Text(verbatim: hint).vayadFont(.caption2, .semibold).foregroundStyle(now ? Look.surface : Look.muted)
                    .padding(.horizontal, 10).padding(.vertical, 2).background(now ? tone : Look.raised, in: Capsule())
                if let does { MapPill(words: does) }
            }
            .padding(.horizontal, 6).padding(.vertical, 12).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .buttonStyle(MapCard(ring: problem ? Look.late : now ? tone : nil))
        .mapBox(box).padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(route == path ? .isSelected : [])
    }

    private var due: some View {
        card(.step(shape.due.id), .mailClock, Look.link, "Still due", lastHint, .outstanding, does: shape.due.does(shape.answer),
             problem: problems.contains(shape.due.index)) { open(.step(shape.due.id)) }
            .contextMenu { StepCommands { run($0, shape.due.id) } }
    }

    /// What became of the day 30 step in this test, when that isn't simply "Day 30".
    private var lastHint: String {
        let usual = String(localized: "Day \(shape.due.step.schedule.offset_days)")
        guard route == .outstanding, let row = rows.first(where: { $0.id == shape.due.index }) else { return usual }
        if row.block != nil, ["missed run", "send limit reached", "workflow stopped earlier"].contains(row.block) { return row.blockWords ?? usual }
        return row.action == .stop ? String(localized: "Stop on day 30") : usual
    }

    /// What follows "Paid in full" and "Needs review". Only one thing can.
    private func end(_ next: String?, _ icon: VayadIcon.Name, _ box: MapBox, _ plus: LocalizedStringResource, _ sheet: PlanSheet) -> some View {
        VStack(spacing: 0) {
            if let next {
                Button { open(sheet) } label: {
                    VStack(spacing: 4) {
                        FillCircle(icon: icon, full: full(box))
                        Text(verbatim: next).vayadFont(.footnote, .semibold)
                    }
                    .padding(.horizontal, 4).padding(.vertical, 10).frame(maxWidth: .infinity)
                }
                .buttonStyle(MapCard()).mapBox(box).padding(.horizontal, 4).padding(.top, 26)
            } else { MapPlus(plus, box: box) { open(sheet) } }
        }
        .frame(maxWidth: .infinity)
    }

    private var chain: some View {
        VStack(spacing: 0) {
            PlanBranches(item: shape.due, full: { full(.branch(shape.due.id, $0)) }, open: open)
            ForEach(shape.after) { item in
                MapPlus("Add a step before \(item.step.schedule.short)") { open(.add(item.index)) }
                StepCard(item: item, answer: shape.answer, problem: problems.contains(item.index), full: full(.step(item.id)), open: open, run: run)
                PlanBranches(item: item, full: { full(.branch(item.id, $0)) }, open: open)
            }
            MapPlus("Add a step at the end", box: .addLast) { open(.add(shape.steps.count)) }
        }
        .frame(maxWidth: .infinity)
    }
}

extension PlanShape.Branch {
    func word(_ index: Int) -> String {
        when == nil ? String(localized: "Else") : index == 0 ? String(localized: "If") : String(localized: "Else if")
    }
}

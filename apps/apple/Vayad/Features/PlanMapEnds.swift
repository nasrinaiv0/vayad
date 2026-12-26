import SwiftUI

/// Who gets the reminders: the chosen clients, up to three of them, or all.
struct PlanPeople: View {
    let studio: PlanStudio
    let full: (Int) -> Bool
    let open: () -> Void

    /// How many cards the row has. The lines and the light need to know.
    static func cards(_ studio: PlanStudio) -> Int {
        let clients = studio.shown.clients.count
        return clients == 0 ? 2 : clients + 1
    }

    var body: some View {
        let shown = studio.shown
        ShareRow(shares: Array(repeating: 1, count: Self.cards(studio))) {
            if shown.clients.isEmpty {
                if studio.people == .all {
                    card(0, Text("All my clients"), .people)
                    card(1, Text("Edit"), .plus)
                } else {
                    card(0, Text("Clients"), .personAdd)
                    card(1, Text("All clients"), .checklist)
                }
            } else {
                ForEach(Array(shown.clients.enumerated()), id: \.element.id) { index, client in guest(index, client) }
                card(shown.clients.count, shown.more > 0 ? Text("\(shown.more) more") : Text("Edit"), .plus)
            }
        }
        .accessibilityElement(children: .contain).accessibilityLabel("Clients")
    }

    private func card(_ index: Int, _ name: Text, _ icon: VayadIcon.Name) -> some View {
        button(index) {
            FillCircle(icon: icon, full: full(index))
            name.vayadFont(.footnote, .semibold)
        }
    }

    private func guest(_ index: Int, _ client: PlanGuest) -> some View {
        button(index) {
            ClientAvatar(name: client.name, side: 32)
                .overlay { Circle().strokeBorder(Look.link, lineWidth: 2.5).padding(-3).opacity(full(index) ? 1 : 0) }
            Text(verbatim: client.name).vayadFont(.footnote, .semibold).lineLimit(2)
        }
    }

    private func button(_ index: Int, @ViewBuilder _ content: () -> some View) -> some View {
        Button(action: open) {
            VStack(spacing: 4) { content() }
                .padding(.horizontal, 4).padding(.vertical, 10).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .buttonStyle(MapCard()).mapBox(.person(index)).padding(.horizontal, 4)
        .accessibilityHint("Opens your clients")
    }
}

/// Where an invoice ends up, and the reminders that follow while it is still due.
struct PlanOutcomes: View {
    let shape: PlanShape
    let route: AutomationRule.Route?
    let full: (MapBox) -> Bool
    let open: (PlanSheet) -> Void
    let add: (Int) -> Void
    let run: (PlanStudio.Command, Int) -> Void

    var body: some View {
        let shares = [1, 1, 1]
        VStack(spacing: 0) {
            ShareRow(shares: shares) {
                card(.paid, .checkCircle, Look.paid, "Paid in full", String(localized: "Stop"), .paid) { open(.info(.paid)) }
                card(.answered, .message, Look.due, "Needs review", String(localized: "Hold"), .review) { open(.info(.review)) }
                due
            }
            ShareRow(shares: shares) {
                Color.clear.frame(height: 0)
                Color.clear.frame(height: 0)
                chain
            }
        }
    }

    private func card(_ box: MapBox, _ icon: VayadIcon.Name, _ tone: Color, _ name: LocalizedStringKey, _ hint: String, _ path: AutomationRule.Route,
                      app: String? = nil, action: @escaping () -> Void) -> some View {
        let now = route == path && full(box)
        return Button(action: action) {
            VStack(spacing: 6) {
                FillCircle(icon: icon, tone: tone, side: 36, full: now)
                Text(name).vayadFont(.footnote, .semibold)
                Text(verbatim: hint).vayadFont(.caption, .semibold).lineLimit(1).minimumScaleFactor(0.9).foregroundStyle(now ? Look.surface : Look.muted)
                    .padding(.horizontal, 8).padding(.vertical, 2).background(now ? tone : Look.raised, in: Capsule())
                if let app { Text(verbatim: app).vayadFont(.caption).foregroundStyle(Look.muted) }
            }
            .padding(.horizontal, 6).padding(.vertical, 12).frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .buttonStyle(MapCard(ring: now ? tone : nil))
        .mapBox(box).padding(.horizontal, 4)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(route == path ? .isSelected : [])
    }

    private var due: some View {
        let schedule = shape.due.step.schedule, day = schedule.offset_days
        return card(.step(shape.due.id), .mailClock, Look.link, "Still due", day > 0 ? String(localized: "Day \(day)") : schedule.short, .outstanding,
                    app: shape.due.step.channel.label) { open(.step(shape.due.id)) }
            .contextMenu { StepCommands { run($0, shape.due.id) } }
    }

    private var chain: some View {
        VStack(spacing: 0) {
            ForEach(shape.after) { item in
                MapPlus("Add a reminder before “\(item.step.schedule.short)”") { add(item.index) }
                StepCard(item: item, full: full(.step(item.id)), open: open, run: run)
            }
            MapPlus("Add a reminder at the end", box: .addLast) { add(shape.steps.count) }
        }
        .frame(maxWidth: .infinity)
    }
}

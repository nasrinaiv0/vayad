import SwiftUI

/// "Start reminders": first the clients, when nobody is chosen yet, then every unpaid invoice they have.
struct StartFlow: View {
    let studio: PlanStudio
    let desk: MessageDesk
    @Binding var isBusy: Bool
    let close: () -> Void
    @State private var choosesFirst: Bool
    @State private var isChosen = false

    init(studio: PlanStudio, desk: MessageDesk, isBusy: Binding<Bool>, close: @escaping () -> Void) {
        self.studio = studio
        self.desk = desk
        _isBusy = isBusy
        self.close = close
        _choosesFirst = State(initialValue: studio.people.isEmpty)
    }

    var body: some View {
        if choosesFirst {
            PlanClients(studio: studio, button: "Continue") { isChosen = true }
                .navigationDestination(isPresented: $isChosen) { page.sheetClose(close) }
        } else { page }
    }

    private var page: some View { StartReminders(start: ReminderStart(), studio: studio, desk: desk, isBusy: $isBusy, close: close) }
}

/// The unpaid invoices with the days their messages come. Nothing starts before the one button is pressed. The same
/// page asks before the map is given to reminders that are running.
struct StartReminders: View {
    private enum Sheet: Identifiable {
        case client(ClientCard, isNew: Bool), plan(ListedInvoice, ClientCard)
        var id: UUID { switch self { case .client(let card, _): card.id; case .plan(let invoice, _): invoice.id } }
    }
    @State private var start: ReminderStart
    let studio: PlanStudio
    let desk: MessageDesk
    @Binding var isBusy: Bool
    let close: () -> Void
    @Environment(NativeAccount.self) private var account
    @State private var sheet: Sheet?

    init(start: ReminderStart, studio: PlanStudio, desk: MessageDesk, isBusy: Binding<Bool>, close: @escaping () -> Void) {
        _start = State(initialValue: start)
        self.studio = studio
        self.desk = desk
        _isBusy = isBusy
        self.close = close
    }

    var body: some View {
        SheetForm {
            if start.work == .done { StartDone(start: start, again: go, close: close) } else { asks }
        }
        .formFoot(isShown: asksToStart) {
            Button(action: go) { Text(verbatim: start.buttonWords).frame(maxWidth: .infinity) }
                .buttonStyle(.vayadPrimary).disabled(start.isBusy || start.chosen.isEmpty)
        }
        .navigationTitle(start.changes ? "Running reminders" : "Start reminders")
        // Going back would lose what started and what didn't.
        .navigationBarBackButtonHidden(start.isBusy)
        .task { await load() }
        .onChange(of: start.isBusy) { isBusy = start.isBusy }
        .sheet(item: $sheet) { shown($0).modifier(AppLockPrivacyCover()) }
    }

    private var asksToStart: Bool { start.work != .done && start.shape == .ready && !start.ready.isEmpty }

    @ViewBuilder private var asks: some View {
        switch start.shape {
        case .loading: LoadingRows(label: "Loading your unpaid invoices", count: 4)
        case .failed: ErrorState(message: String(localized: "Your invoices couldn’t be loaded.")) { await load() }
        case .ready where start.offers.isEmpty:
            EmptyState("Nothing to collect", text: start.invoice == nil ? "The clients you chose have no unpaid invoices."
                       : "This invoice is paid or archived, so it needs no reminders.", button: "Close", action: close)
        case .ready: offers
        }
    }

    @ViewBuilder private var offers: some View {
        if start.changes {
            Text("Use for running reminders?").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            Text("These days and words replace every message you haven’t sent yet. What you sent stays in the history.").vayadFont(.subheadline).foregroundStyle(Look.muted)
        }
        Group {
            if start.ready.count > 1 { tools }
            if !start.ready.isEmpty { CardRows(rows: start.ready) { OfferRow(offer: $0, isOn: start.isChosen($0), toggle: start.toggle) } }
            if !start.stopped.isEmpty { stopped }
        }
        .disabled(start.isBusy)
        if start.changes {
            Button("Keep as they are", action: close).buttonStyle(.vayadQuiet).disabled(start.isBusy).frame(maxWidth: .infinity)
        } else if !start.ready.isEmpty {
            Text("On each day the message is ready, and you send it yourself. Reminders stop when the invoice is paid.")
                .vayadFont(.footnote).foregroundStyle(Look.muted)
        }
    }

    private var tools: some View {
        Beside {
            Text("\(start.chosen.count) of \(start.ready.count) chosen").vayadFont(.footnote).foregroundStyle(Look.muted)
        } trailing: {
            Button(start.chosen.isEmpty ? "Choose all" : "Clear") { start.toggleAll() }.buttonStyle(CardLink())
        }
    }

    private var stopped: some View {
        VStack(alignment: .leading, spacing: 4) {
            SectionHeading(start.changes ? "These stay as they are" : start.ready.isEmpty ? "Nothing can start yet" : "Not included")
            CardRows(rows: start.stopped) { offer in
                Beside { OfferFacts(offer: offer, reason: offer.reason) } trailing: {
                    if !start.changes, let help = help(offer) {
                        Button(help.words) { sheet = help.sheet }.buttonStyle(.vayadQuiet)
                            .accessibilityLabel(Text(verbatim: help.spoken))
                    }
                }
            }
        }
    }

    /// What helps an invoice that can't start, where the person can do something about it.
    private func help(_ offer: ReminderOffer) -> (words: LocalizedStringKey, spoken: String, sheet: Sheet)? {
        switch offer.status {
        case .missing: offer.client.map { ("Add it", String(localized: "Add it for \(offer.name)"), .client($0, isNew: false)) }
        case .unknown: ("Add client", String(localized: "Add \(offer.name) to your clients"), .client(ClientCard(name: offer.invoice.client), isNew: true))
        case .passed:
            if let invoice = offer.listed, let client = offer.client {
                ("Start reminders", String(localized: "Start reminders for \(offer.name)"), .plan(invoice, client))
            } else { nil }
        default: nil
        }
    }

    @ViewBuilder private func shown(_ sheet: Sheet) -> some View {
        switch sheet {
        case .client(let card, let isNew): ClientEditor(card: card, isNew: isNew) { _ in Task { await load() } }
        case .plan(let invoice, let client): ReminderPlanForm(estimate: invoice.estimate, client: client, desk: desk) { Task { await load() } }
        }
    }

    private func load() async {
        if let grant = account.grant { await start.load(studio.now, desk, account.service, grant) }
    }

    /// It goes on when the page leaves. What was asked for is then in the list of running reminders.
    private func go() {
        guard let grant = account.grant else { return }
        Task { await start.start(desk, account.service, grant) }
    }
}

/// Whose invoice it is, its number, what is left to pay and when it was due.
private struct OfferFacts: View {
    let offer: ReminderOffer
    var reason: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(verbatim: offer.name).vayadFont(.body, .medium).foregroundStyle(Look.ink).lineLimit(3)
            Text(verbatim: offer.facts()).vayadFont(.footnote).foregroundStyle(Look.muted)
            if let reason { Text(verbatim: reason).vayadFont(.footnote).foregroundStyle(Look.inkSoft) }
        }
        .frame(maxWidth: .infinity, alignment: .leading).multilineTextAlignment(.leading)
        .accessibilityElement(children: .combine)
    }
}

/// One invoice that can start: the days its messages come, and a check to leave it out.
private struct OfferRow: View {
    let offer: ReminderOffer
    let isOn: Bool
    let toggle: (ReminderOffer) -> Void

    var body: some View {
        Button { toggle(offer) } label: {
            HStack(alignment: .top, spacing: Look.gap) {
                VStack(alignment: .leading, spacing: 6) {
                    OfferFacts(offer: offer)
                    Text(verbatim: offer.dayWords()).vayadFont(.footnote, .medium).foregroundStyle(isOn ? Look.link : Look.muted)
                    if let passed = offer.passedWords { Text(verbatim: passed).vayadFont(.footnote).foregroundStyle(Look.muted) }
                }
                .multilineTextAlignment(.leading)
                ChoiceMark(isOn: isOn)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine).accessibilityAddTraits(isOn ? .isSelected : [])
    }
}

/// What really started, where to find it, and a way to try the rest again.
private struct StartDone: View {
    let start: ReminderStart
    let again: () -> Void
    let close: () -> Void

    var body: some View {
        Text(verbatim: start.doneWords).vayadFont(.title3).accessibilityAddTraits(.isHeader)
        if let day = start.firstDay {
            HStack(spacing: 10) {
                VayadIcon(.checkCircle, size: 22).foregroundStyle(Look.paid)
                Text(verbatim: day <= Dates.today() ? String(localized: "The first message is ready today.") : String(localized: "The first message is ready on \(Dates.short(day))."))
                    .vayadFont(.body, .semibold)
            }
            .accessibilityElement(children: .combine)
            Text("You find each message under “Ready to send” on Home, in Notifications and on the client’s page.").vayadFont(.subheadline).foregroundStyle(Look.muted)
        }
        if start.failed.isEmpty {
            Button(action: close) { Text("Done").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
        } else {
            VStack(alignment: .leading, spacing: 4) {
                SectionHeading(start.failed.count == 1 ? "1 invoice didn’t start" : "\(start.failed.count) invoices didn’t start")
                CardRows(rows: start.failed) { OfferFacts(offer: $0.offer, reason: $0.reason) }
            }
            Button(action: again) { Text("Try again").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            Button("Close", action: close).buttonStyle(.vayadQuiet).frame(maxWidth: .infinity)
        }
    }
}

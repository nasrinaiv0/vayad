import SwiftUI

/// An invoice that is ready to go out: its finished page and the message next to it.
struct OutgoingInvoice: Identifiable {
    let id = UUID()
    let file: InvoicePDF
    let desk: SendDesk
}

/// Where the invoice goes. Vayad opens the app with the words ready, and the person presses send there.
struct SendSheet: View {
    enum Step: Hashable { case ask(SendWay.App, SendWay.Missing), country, write(SendWay.App), pdf, reminders }

    let invoice: OutgoingInvoice
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @Environment(\.dismiss) private var dismiss
    @State private var path: [Step]
    @State private var plans = MessageDesk()
    @State private var region = PhoneNumber.home()
    @State private var planning: ClientProfile.Estimate?
    @State private var notice: WorkNotice?

    /// `path` opens a page right away, for the pictures.
    init(invoice: OutgoingInvoice, path: [Step] = []) {
        self.invoice = invoice
        _path = State(initialValue: path)
    }

    private var desk: SendDesk { invoice.desk }
    private let place = String(localized: "Send")

    var body: some View {
        NavigationStack(path: $path) {
            SendWays(desk: desk, choose: choose) { path.append(.pdf) }
                .navigationTitle("Send")
                .sheetClose { dismiss() }
                .navigationDestination(for: Step.self, destination: page)
        }
        .workNotice($notice)
        .task { await load() }
        .sheet(item: $planning) { ReminderPlanForm(estimate: $0, client: desk.client, desk: plans) { dismiss() }.modifier(AppLockPrivacyCover()) }
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
    }

    @ViewBuilder private func page(_ step: Step) -> some View {
        switch step {
        case .ask(let app, let missing):
            AskDetail(missing: missing, client: desk.client.name, region: $region, chooseCountry: { path.append(.country) }) { keep(missing, $0, for: app) }
                .innerPage(verbatim: app.label, backTo: place)
        case .country: CallingCodeList(region: $region, place: String(localized: "Phone number"))
        case .write(let app): WriteMessage(app: app, invoice: invoice, sent: sent).innerPage(verbatim: app.label, backTo: place)
        case .pdf: SendPDF(invoice: invoice, sent: sent).innerPage("Another app", backTo: place)
        case .reminders:
            OfferReminders(skip: { dismiss() }) { planning = draft.remindable }
                .navigationTitle("Plan reminders")
                .navigationBarBackButtonHidden()
        }
    }

    private func load() async {
        guard let grant = account.grant else { return }
        async let client: Void = desk.find(account.service, grant)
        async let reminders: Void = plans.load(account.service, grant)
        _ = await (client, reminders)
    }

    private func choose(_ app: SendWay.App) {
        account.shareNotice = ""
        if case .missing(let missing) = desk.message.way(app, to: desk.client, saying: desk.words) { path.append(.ask(app, missing)) }
        else { path.append(.write(app)) }
    }

    /// The person goes on at once. The client's page learns it meanwhile.
    private func keep(_ missing: SendWay.Missing, _ value: String, for app: SendWay.App) {
        guard let grant = account.grant else { return }
        Task {
            if await !desk.keep(missing, value, account.service, grant) {
                notice = WorkNotice("Vayad couldn’t save this for your client. You can still send now.", isProblem: true)
            }
        }
        path = [.write(app)]
    }

    private func sent() {
        if desk.offers(draft.remindable, plans) { path.append(.reminders) } else { dismiss() }
    }
}

/// The apps in one list, the client's own choice first. Every row says how it reaches them.
private struct SendWays: View {
    private enum Way: Identifiable {
        case app(SendChoice), other
        var id: String { if case .app(let choice) = self { choice.app.rawValue } else { "other" } }
    }
    let desk: SendDesk
    let choose: (SendWay.App) -> Void
    let other: () -> Void

    var body: some View {
        SheetForm {
            Text("How do you want to send it?").vayadFont(.body).foregroundStyle(Look.muted)
            if desk.isKnown {
                CardRows(rows: SendChoice.all(for: desk.client).map(Way.app) + [.other]) { way in
                    switch way {
                    case .app(let choice): row(choice)
                    case .other:
                        Button(action: other) { VayadRow("Another app", detail: "Sends the PDF", icon: .share, opens: true) }.buttonStyle(.plain)
                    }
                }
            } else { LoadingRows(label: "Loading the ways to send") }
        }
    }

    private func row(_ choice: SendChoice) -> some View {
        let attaches = choice.app == .email && MailWindow.isAvailable
        return Button { choose(choice.app) } label: {
            VayadRow(verbatim: choice.app.label, detail: attaches ? String(localized: "With the PDF attached") : choice.detail(desk.client),
                     icon: choice.app.icon, opens: true) {
                if choice.app == desk.client.preferred { StatusChip("Preferred") }
            }
        }
        .buttonStyle(.plain)
    }
}

/// Asks for the one thing an app needs to open the right chat.
private struct AskDetail: View {
    let missing: SendWay.Missing
    let client: String
    @Binding var region: String
    let chooseCountry: () -> Void
    let done: (String) -> Void
    @State private var typed = ""
    @State private var isWrong = false

    var body: some View {
        SheetForm {
            NamedField(name: name, problem: isWrong ? Text(problem) : nil) {
                switch missing {
                case .phone: PhoneEntry(name: name, region: region, number: $typed, chooseCountry: chooseCountry)
                case .email: TextField(name, text: $typed, prompt: Text(verbatim: "client@example.com").foregroundStyle(Look.muted)).textContentType(.emailAddress).typesAddress(.email)
                case .messenger, .instagram, .telegram:
                    TextField(name, text: $typed, prompt: Text("Username or profile link").foregroundStyle(Look.muted)).typesAddress(.plain)
                }
            }
            if !client.isEmpty {
                Text("Vayad keeps it for \(client), so you’re asked only once.").vayadFont(.footnote).foregroundStyle(Look.muted)
            }
        }
        .selectsNumbers()
        .formFoot { Button(action: next) { Text("Continue").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary) }
        .onSubmit(next)
        .onChange(of: typed) { isWrong = false }
        .onChange(of: region) { isWrong = false }
    }

    private func next() {
        if let value = missing.read(typed, region: region) { done(value) } else { isWrong = true }
    }

    private var name: LocalizedStringKey {
        switch missing {
        case .email: "Email address"
        case .phone: "Phone number"
        case .messenger: "Messenger username"
        case .instagram: "Instagram username"
        case .telegram: "Telegram username"
        }
    }

    private var problem: LocalizedStringKey {
        switch missing {
        case .email: "Check the email address."
        case .phone: "Check the phone number and its country."
        case .messenger, .instagram, .telegram: "Paste their profile link or type their username."
        }
    }
}

/// Asked once, after the person said that they sent the invoice. "Not now" is as easy as yes.
private struct OfferReminders: View {
    let skip: () -> Void
    let plan: () -> Void

    var body: some View {
        SheetForm {
            Text("Vayad can have a message ready on the days you choose, until it’s paid. You send each one yourself.").vayadFont(.body)
            Button(action: plan) { Text("Plan reminders").frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
            Button(action: skip) { Text("Not now").frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
        }
    }
}

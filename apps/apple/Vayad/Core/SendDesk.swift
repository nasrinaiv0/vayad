import Foundation
import Observation

/// An app that can take an invoice to a client, and how much of the way there Vayad knows. The web app has the same
/// list in features/send/apps.ts.
struct SendChoice: Identifiable, Hashable, Sendable {
    enum Reach: CaseIterable, Sendable {
        /// Opens the chat with this client.
        case chat
        /// The person picks the chat in the other app.
        case pick
        /// Needs an address, a number or a username first.
        case ask
    }
    let app: SendWay.App
    let reach: Reach
    var id: SendWay.App { app }

    /// Every app that works on this device. The client's own choice comes first, then the apps that open their chat,
    /// then those where the person picks it, then those that still need a detail.
    static func all(for client: ClientCard, on device: SendWay.Device = .own) -> [SendChoice] {
        let found = SendWay.App.allCases.compactMap { app -> SendChoice? in
            switch SendWay(app, to: client, text: "", short: "", subject: "", on: device) {
            case .open(let opening): SendChoice(app: app, reach: opening.pick ? .pick : .chat)
            case .missing: SendChoice(app: app, reach: .ask)
            case .phoneOnly: nil
            }
        }
        return found.filter { $0.app == client.preferred }
            + Reach.allCases.flatMap { reach in found.filter { $0.reach == reach && $0.app != client.preferred } }
    }

    /// How this app reaches the client.
    func detail(_ client: ClientCard) -> String {
        switch reach {
        case .pick: return String(localized: "You choose the chat there")
        case .ask:
            switch app {
            case .email: return String(localized: "Add an email address")
            case .messenger, .instagram, .telegram: return String(localized: "Add a username")
            case .whatsapp, .viber, .line, .sms: return String(localized: "Add a number")
            }
        case .chat:
            switch app {
            case .email: return client.email
            case .messenger: return client.messenger
            case .instagram: return "@" + client.instagram
            case .telegram where !client.telegram.isEmpty: return "@" + client.telegram
            case .whatsapp, .viber, .telegram, .line, .sms: return PhoneNumber.shown(client.phone)
            }
        }
    }
}

extension AutomationRule.Channel {
    /// The one button of a message, so people know what a tap does before they tap.
    func button(paste: Bool) -> String {
        switch self {
        case .email: String(localized: "Open your mail app")
        case .sms: String(localized: "Open your messages")
        default: paste ? String(localized: "Copy and open \(label)") : String(localized: "Open \(label)")
        }
    }

    /// What Vayad knows afterwards. It never says that something was sent.
    var opened: String {
        switch self {
        case .email: String(localized: "Opened in your mail app. Vayad can’t see what happens there.")
        case .sms: String(localized: "Opened in your messages. Vayad can’t see what happens there.")
        default: String(localized: "Opened in \(label). Vayad can’t see what happens there.")
        }
    }

    var failed: String { String(localized: "\(label) could not be opened. Choose another app.") }
}

extension SendWay.Missing {
    /// The detail that opens the chat, by the rules of the client's own page. Nil when it can't be right.
    func read(_ typed: String, region: String) -> String? {
        var form = ClientForm(ClientCard(name: InvoiceWords.title))
        switch self {
        case .email: form.email = typed
        case .phone: (form.region, form.number) = (region, typed)
        case .messenger: form.messenger = typed
        case .instagram: form.instagram = typed
        case .telegram: form.telegram = typed
        }
        guard case .success(let card) = form.card(), !card[self].isEmpty else { return nil }
        return card[self]
    }
}

extension ClientCard {
    subscript(missing: SendWay.Missing) -> String {
        get {
            switch missing {
            case .email: email
            case .phone: phone
            case .messenger: messenger
            case .instagram: instagram
            case .telegram: telegram
            }
        }
        set {
            switch missing {
            case .email: email = newValue
            case .phone: phone = newValue
            case .messenger: messenger = newValue
            case .instagram: instagram = newValue
            case .telegram: telegram = newValue
            }
        }
    }
}

/// What a client reads next to their invoice: the person's words, then what Vayad adds and keeps right.
struct InvoiceMessage: Equatable, Sendable {
    let business, label, currency, total, dueDate: String
    let payments: [PaymentMethod]
    /// "Tax invoice", when the person chose a title of their own.
    var title: String?

    var subject: String {
        guard let title else { return InvoiceWords.subject(label, from: business) }
        // Without a number the label is the word that the title stands for.
        let name = InvoiceWords.name(title: title, number: label == InvoiceWords.title ? "" : label)
        return business.isEmpty ? name : name + " from " + business
    }

    /// The first words. The person can change them.
    static func words(for client: String) -> String {
        ReminderWords.letter(to: client, String(localized: "Here is your invoice. Let me know if you have any questions."))
    }

    /// How the message goes out in one app.
    func way(_ app: SendWay.App, to client: ClientCard, saying words: String, on device: SendWay.Device = .own) -> SendWay {
        let text = text(words)
        return SendWay(app, to: client, text: text.full, short: text.short(), subject: subject, on: device)
    }

    /// The whole message, for an app that Vayad doesn't know.
    func whole(_ words: String) -> String { text(words).full }

    /// The part that Vayad adds and the person can't change.
    func added(_ app: SendWay.App, to client: ClientCard, on device: SendWay.Device = .own) -> String {
        if case .open(let opening) = way(app, to: client, saying: "", on: device) { opening.text } else { whole("") }
    }

    /// An app with less room, or one that drops some lines, changes the words. Then the person sees the result as well.
    func changes(_ words: String, in app: SendWay.App, to client: ClientCard, on device: SendWay.Device = .own) -> Bool {
        guard case .open(let opening) = way(app, to: client, saying: words, on: device) else { return false }
        return opening.text != [words.trimmed, added(app, to: client, on: device)].filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Why the client reads something else than what is written here, or what the person has to do in the other app.
    /// `hasWindow` is true when Apple's own window takes the text.
    func note(_ app: SendWay.App, _ opening: SendWay.Opening, hasWindow: Bool) -> String? {
        switch app {
        case .email: return nil
        case .viber where !payments.isEmpty:
            return String(localized: "You choose the chat in Viber. It takes 200 characters, so your payment details stay out.")
        case .sms where Self.hasLink(whole("")) && !Self.hasLink(opening.text):
            return String(localized: "Links stay out, because many networks in the Philippines block texts with a link.")
        case .sms:
            return hasWindow ? nil : String(localized: "The message is copied too. If the text is missing there, paste it.")
        default:
            if opening.paste { return String(localized: "\(app.label) can’t take the text from Vayad. It’s copied for you, so paste it in the chat.") }
            return opening.pick ? String(localized: "You choose the chat in \(app.label).") : nil
        }
    }

    private static func hasLink(_ text: String) -> Bool { text.contains(#/https?:/#.ignoresCase()) }

    private func text(_ words: String) -> ReminderText {
        ReminderText(words: words, business: business, label: label, currency: currency, balance: total, dueDate: dueDate, payments: payments)
    }
}

@MainActor extension DraftStore {
    /// What goes with this invoice when it is sent, or nil while its total isn't there.
    var message: InvoiceMessage? {
        guard let totals = amounts else { return nil }
        let fields = printed, number = fields.number.trimmed, extra = fields.extraWords.trimmed
        let payments = fields.methods.isEmpty && !extra.isEmpty ? [PaymentMethod(name: "", details: extra)] : fields.methods
        return InvoiceMessage(business: fields.sender.name.trimmed, label: number.isEmpty ? InvoiceWords.title : number,
                              currency: totals.currency, total: totals.total, dueDate: form.due, payments: payments, title: fields.title)
    }

    /// The saved invoice that reminders can follow, or nil when there is nothing to pay or something isn't saved.
    var remindable: ClientProfile.Estimate? {
        guard isSaved, let saved, let totals = amounts, let left = Decimal(string: totals.total), left > 0 else { return nil }
        let number = printed.number.trimmed
        return ClientProfile.Estimate(id: saved.id, number: number.isEmpty ? nil : number, issue_date: form.issued, due_date: form.due,
                                      currency: totals.currency, total: totals.total, balance: totals.total, state: .due)
    }
}

/// One invoice on its way to one client: how to reach them and what they read.
@MainActor @Observable
final class SendDesk {
    let message: InvoiceMessage
    /// The client as the invoice names them, with what their own page adds.
    private(set) var client: ClientCard
    /// False while their page is on its way. Without an answer, less is known and everything still works.
    private(set) var isKnown = false
    var words: String
    /// The PDF went to the app that the person picked.
    private(set) var handedOver = false
    /// Two of the person's clients have this name and neither has this address. Nobody is guessed, because the message
    /// would open at another person.
    private(set) var isShared = false
    @ObservationIgnored private var card: ClientCard?
    @ObservationIgnored private var unread = false

    init(_ message: InvoiceMessage, to party: DraftContent.Party, home: String = PhoneNumber.home()) {
        self.message = message
        client = ClientCard(name: party.name.trimmed, email: party.email.trimmed, phone: PhoneNumber.read(party.phone, region: home) ?? "")
        words = InvoiceMessage.words(for: party.name)
    }

    func find(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard !isKnown else { return }
        if !client.name.isEmpty {
            do {
                switch try await service.card(named: client.name, email: client.email, grant: grant) {
                case .one(let found): card = found
                case .several: isShared = true
                case .nobody: break
                }
            } catch { unread = true }
        }
        guard !Task.isCancelled else { return }
        if var card {
            // What the invoice says about them goes before what their page knows.
            if !client.email.isEmpty { card.email = client.email }
            if !client.phone.isEmpty { card.phone = client.phone }
            client = card
        }
        isKnown = true
    }

    /// Keeps a detail that the person just gave, so they are asked only once. False when only this message knows it.
    func keep(_ missing: SendWay.Missing, _ value: String, _ service: AccountService, _ grant: AccountService.Grant) async -> Bool {
        client[missing] = value
        // Nobody knows which of two clients it is for, so it counts for this message alone.
        guard !client.name.isEmpty, !isShared else { return true }
        // Without an answer they may well have a page, and a second one would split their history.
        guard !unread else { return false }
        do {
            if let card {
                try await service.changeCard(card.id, missing, value, grant: grant)
            } else {
                var new = ClientCard(id: client.id, name: client.name, email: client.email)
                new[missing] = value
                try await service.addCard(new, grant: grant)
                card = new
            }
            return true
        } catch { return false }
    }

    func handOver() { handedOver = true }

    /// Reminders are offered once, for an invoice without any, and only for a client who wants them.
    func offers(_ invoice: ClientProfile.Estimate?, _ plans: MessageDesk) -> Bool {
        guard let invoice, plans.shape == .ready, !isShared, !client.opted_out else { return false }
        return plans.plan(for: invoice, of: client.id) == nil
    }
}

extension AccountService {
    enum NamedClient: Equatable, Sendable { case nobody, one(ClientCard), several }

    /// The client an invoice is for. It knows them by name, and the email address settles two with the same name.
    func card(named name: String, email: String, grant: Grant) async throws -> NamedClient {
        func key(_ name: String) -> String { name.split(whereSeparator: \.isWhitespace).joined(separator: " ").lowercased() }
        let same = try await cards(named: name.trimmed, grant: grant).filter { key($0.name) == key(name) }
        if let known = same.first(where: { !email.isEmpty && $0.email.lowercased() == email.lowercased() }) { return .one(known) }
        return same.count > 1 ? .several : same.first.map { .one($0) } ?? .nobody
    }
}

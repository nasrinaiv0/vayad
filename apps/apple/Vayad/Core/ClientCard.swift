import Foundation

/// A client with every way to reach them. Empty means unknown. The columns are those of `workspace_clients`.
struct ClientCard: Codable, Identifiable, Hashable, Sendable {
    typealias App = AutomationRule.Channel

    var id = UUID()
    var name = ""
    var email = ""
    /// Such as "+639170000000".
    var phone = ""
    var messenger = ""
    var instagram = ""
    var telegram = ""
    /// The app they like best, or empty.
    var channel = ""
    /// They asked for no reminders, so none is prepared for them.
    var opted_out = false

    var preferred: App? {
        get { App(rawValue: channel) }
        set { channel = newValue?.rawValue ?? "" }
    }

    /// Apps that open a chat with this client. Viber and LINE only let the person pick the chat there.
    var ways: [App] {
        let known: [App] = [.email, .sms, .whatsapp, .messenger, .instagram, .telegram].filter { chat($0) != nil }
        return known.filter { $0 == preferred } + known.filter { $0 != preferred }
    }

    /// Opens an empty chat. Nothing is written or sent.
    func chat(_ app: App) -> URL? {
        let digits = String(phone.dropFirst())
        switch app {
        case .email: return email.isEmpty ? nil : URL(string: "mailto:" + Self.address(email))
        case .sms: return phone.isEmpty ? nil : URL(string: "sms:" + phone)
        case .whatsapp: return phone.isEmpty ? nil : URL(string: "https://wa.me/" + digits)
        case .messenger: return messenger.isEmpty ? nil : URL(string: "https://m.me/" + messenger)
        case .instagram: return instagram.isEmpty ? nil : URL(string: "https://ig.me/m/" + instagram)
        case .telegram: return telegram.isEmpty ? nil : URL(string: "https://t.me/" + telegram)
        case .viber, .line: return nil
        }
    }

    /// An email address inside a link. Only the @ stays as it is.
    static func address(_ email: String) -> String {
        email.addingPercentEncoding(withAllowedCharacters: .linkText)?.replacingOccurrences(of: "%40", with: "@") ?? ""
    }
}

extension CharacterSet {
    /// The characters that encodeURIComponent leaves alone, so links are the same as the web app's.
    static let linkText = CharacterSet(charactersIn: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.!~*'()")
}

/// What the person types about a client, and what is wrong with it before it is saved.
struct ClientForm: Equatable, Sendable {
    enum Problem: Error, Equatable, Sendable { case name, email, phone, messenger, instagram, telegram }

    var name: String
    var email: String
    /// The country in front of the number, such as "PH".
    var region: String
    var number: String
    var messenger: String
    var instagram: String
    var telegram: String
    var preferred: ClientCard.App?
    var noReminders: Bool
    private let id: UUID

    init(_ card: ClientCard, home: String = PhoneNumber.home()) {
        id = card.id
        name = card.name
        email = card.email
        (region, number) = card.phone.isEmpty ? (home, "") : PhoneNumber.split(card.phone, home: home)
        messenger = card.messenger
        instagram = card.instagram
        telegram = card.telegram
        preferred = card.preferred
        noReminders = card.opted_out
    }

    func card() -> Result<ClientCard, Problem> {
        var card = ClientCard(id: id, name: Self.line(name), email: Self.line(email))
        guard !card.name.isEmpty, card.name.count <= 120 else { return .failure(.name) }
        guard card.email.isEmpty || (card.email.count <= 254 && card.email.wholeMatch(of: #/[^\s@]+@[^\s@]+\.[^\s@]+/#) != nil) else { return .failure(.email) }
        guard let phone = PhoneNumber.read(number, region: region) else { return .failure(.phone) }
        guard let messenger = Self.username(messenger, sites: ["m.me", "messenger.com", "facebook.com", "fb.com"], rule: #/[A-Za-z0-9.]{1,50}/#) else { return .failure(.messenger) }
        guard let instagram = Self.username(instagram, sites: ["instagram.com", "ig.me"], rule: #/[A-Za-z0-9._]{1,30}/#) else { return .failure(.instagram) }
        guard let telegram = Self.username(telegram, sites: ["t.me", "telegram.me"], rule: #/[A-Za-z][A-Za-z0-9_]{3,31}/#) else { return .failure(.telegram) }
        card.phone = phone
        card.messenger = messenger
        card.instagram = instagram
        card.telegram = telegram
        card.preferred = preferred
        card.opted_out = noReminders
        return .success(card)
    }

    /// One line without control characters, because names and addresses reach the head of an email.
    private static func line(_ text: String) -> String {
        String(String.UnicodeScalarView(text.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }))
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    /// A username, also from a pasted profile link. Empty stays empty. Nil when the app has no such name.
    private static func username(_ typed: String, sites: [String], rule: Regex<Substring>) -> String? {
        var text = Substring(line(typed)).trimmingPrefix(#/https?:\/\//#.ignoresCase()).trimmingPrefix(#/(www|web|m)\.(?=[^\/]*\.)/#.ignoresCase())
        if let site = sites.first(where: { text.lowercased().hasPrefix($0 + "/") }) {
            text = text.dropFirst(site.count + 1)
            if let number = text.firstMatch(of: #/^profile\.php\?(?:.*&)?id=([0-9]+)/#) { text = number.1 }
            // A chat link has a short part before the name.
            for part in ["t/", "m/"] where text.hasPrefix(part) { text = text.dropFirst(part.count) }
            text = text.prefix { !"/?#".contains($0) }
        }
        let name = String(text.trimmingPrefix("@"))
        return name.isEmpty || name.wholeMatch(of: rule) != nil ? name : nil
    }
}

extension AccountService {
    private static let cards = "/rest/v1/workspace_clients?select=id,name,email,phone,messenger,instagram,telegram,channel,opted_out"

    /// Every way to reach one client of the person's own directory.
    func card(_ id: UUID, grant: Grant) async throws -> ClientCard {
        try only(id, await database(.get, Self.row(id, grant), grant: grant))
    }

    /// These clients with every way to reach them. One who was deleted since is not in the answer.
    func cards(_ ids: [UUID], grant: Grant) async throws -> [ClientCard] {
        var found: [ClientCard] = []
        for start in stride(from: 0, to: ids.count, by: 50) {
            let some = ids[start..<min(start + 50, ids.count)].map { $0.uuidString.lowercased() }.joined(separator: ",")
            found += try await database(.get, Self.own(grant) + "&id=in.(\(some))", grant: grant) as [ClientCard]
        }
        return found
    }

    /// Clients with this name, whatever its capitals.
    func cards(named name: String, grant: Grant) async throws -> [ClientCard] {
        let wanted = name.replacing(#/[\\_%]/#) { "\\" + $0.output }.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? ""
        return try await database(.get, Self.own(grant) + "&name=ilike.\(wanted)&order=id.asc&limit=20", grant: grant)
    }

    func addCard(_ card: ClientCard, grant: Grant) async throws {
        _ = try only(card.id, await database(.post, Self.cards, grant: grant, body: card, prefer: "return=representation"))
    }

    func changeCard(_ card: ClientCard, grant: Grant) async throws {
        guard var changes = try JSONValue(card).object else { throw APIError.decoding }
        changes["id"] = nil
        _ = try only(card.id, await database(.patch, Self.row(card.id, grant), grant: grant, body: changes, prefer: "return=representation"))
    }

    /// Changes one detail only, so nothing else that was typed meanwhile is lost.
    func changeCard(_ id: UUID, _ missing: SendWay.Missing, _ value: String, grant: Grant) async throws {
        _ = try only(id, await database(.patch, Self.row(id, grant), grant: grant, body: [missing.rawValue: value], prefer: "return=representation"))
    }

    private static func row(_ id: UUID, _ grant: Grant) -> String {
        own(grant) + "&id=eq.\(id.uuidString.lowercased())"
    }
    private static func own(_ grant: Grant) -> String {
        cards + "&workspace_id=is.null&owner_id=eq.\(grant.user.id.uuidString.lowercased())"
    }

    /// The database answers with the row it read or changed. No row means that there is none for this person.
    private func only(_ id: UUID, _ rows: [ClientCard]) throws -> ClientCard {
        guard rows.count == 1, rows[0].id == id else { throw APIError.server(404) }
        return rows[0]
    }
}

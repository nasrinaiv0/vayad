import Foundation

/// A client in the person's own directory.
struct Contact: Codable, Identifiable, Hashable, Sendable {
    var id = UUID()
    var name = ""
    var email = ""
    var phone: String?

    /// What tells two people with one name apart: the email address, or else the phone number.
    var reach: String? {
        if !email.isEmpty { return email }
        return phone.flatMap { $0.isEmpty ? nil : PhoneNumber.shown($0) }
    }
}

extension Contact {
    init(_ card: ClientCard) { self.init(id: card.id, name: card.name, email: card.email, phone: card.phone) }
}

struct ContactPage: Sendable {
    static let size = 50
    let contacts: [Contact]
    let hasMore: Bool
}

/// The look of a client's estimates. Without a design it is Vayad's standard paper.
struct ClientDesign: Codable, Hashable, Sendable {
    var design: TemplateSpec?
    var background: String?

    func encode(to encoder: any Encoder) throws {
        var record = encoder.container(keyedBy: CodingKeys.self)
        // The service wants to read "none" here, not a missing field.
        try record.encode(design, forKey: .design)
        try record.encodeIfPresent(design == nil ? nil : background, forKey: .background)
    }
}

extension BusinessProfile {
    /// The look of every invoice for a client without a design of their own.
    var look: ClientDesign { ClientDesign(design: design, background: background.isEmpty ? nil : background) }
}

/// Money the person says they received. Vayad does not collect or confirm it. Keep this value until the service
/// answers and send the same one again after a lost connection, so one payment never counts twice.
struct ReceivedPayment: Encodable, Hashable, Sendable {
    let id = UUID()
    let estimate_id: UUID
    let amount: String
    /// A calendar day up to today, such as "2026-12-25".
    let paid_on: String
}

/// One client's page from the service. Money the person recorded, never a confirmed payment.
struct ClientProfile: Decodable, Equatable, Sendable {
    struct Amount: Decodable, Equatable, Sendable {
        let currency: String
        let collected: String
        let due: String
        let overdue: String
    }
    struct Estimate: Decodable, Equatable, Identifiable, Sendable {
        enum State: String, Decodable, Sendable { case due, partly_paid, overdue, paid, archived, nothing_to_pay }
        let id: UUID
        /// The first save. Payments and reminders belong to it, however often the invoice is saved. An older service leaves it out.
        var root_id: UUID?
        let number: String?
        var issue_date = ""
        let due_date: String
        let currency: String
        let total: String
        let balance: String
        let state: State
        /// What is left while it is open, and the full amount after that.
        var shown: String { isOpen ? balance : total }
        /// Something is left to pay, so a payment can be recorded.
        var isOpen: Bool { state.isOpen }
    }
    struct Event: Decodable, Equatable, Sendable {
        enum Kind: String, Decodable, Sendable { case saved, updated, payment, reminder }
        let kind: Kind
        let at: String
        let label: String
        let currency: String?
        let amount: String?
        /// Only on a payment: the day the person says it came in, and the number to remove it with.
        var paid_on: String?
        var payment_id: UUID?
    }
    let id: UUID
    let name: String
    let email: String
    /// What new estimates for this client look like. Nil when nothing is chosen, or when this app can't draw it yet.
    @Lenient var design: ClientDesign? = nil
    let money: [Amount]
    let estimate_count: Int
    let estimates: [Estimate]
    let activity: [Event]

    static func decode(_ data: Data) throws -> ClientProfile { try JSONDecoder().decode(ClientProfile.self, from: data) }

    static func load(_ id: UUID, grant: AccountService.Grant) async throws -> ClientProfile {
        try await AccountService().client(id, grant: grant)
    }
}

/// A part that a newer version of the service may write in a way this app can't read yet. It becomes nil, and the
/// rest of the answer still opens.
@propertyWrapper
struct Lenient<Value: Decodable & Equatable & Sendable>: Decodable, Equatable, Sendable {
    var wrappedValue: Value?

    init(wrappedValue: Value?) { self.wrappedValue = wrappedValue }
    init(from decoder: any Decoder) throws { wrappedValue = try? decoder.singleValueContainer().decode(Value.self) }
}

extension KeyedDecodingContainer {
    func decode<Value>(_ type: Lenient<Value>.Type, forKey key: Key) throws -> Lenient<Value> {
        try decodeIfPresent(type, forKey: key) ?? Lenient(wrappedValue: nil)
    }
}

/// The directory lives in the account database. Money, designs and activity come from the service. Both need Premium.
extension AccountService {
    private static let directory = "/rest/v1/workspace_clients?select=id,name,email,phone&workspace_id=is.null"

    private static func path(_ id: UUID, _ rest: String = "") -> String {
        "/api/v1/personal/clients/" + id.uuidString.lowercased() + rest
    }

    // MARK: The directory

    func contacts(matching words: String = "", page: Int = 0, grant: Grant) async throws -> ContactPage {
        let wanted = words.trimmingCharacters(in: .whitespacesAndNewlines).replacing(#/[\\_%]/#) { "\\" + $0.output }
        let filter = wanted.addingPercentEncoding(withAllowedCharacters: .alphanumerics).map { "&name=ilike.%25\($0)%25" } ?? ""
        let path = Self.directory + "&owner_id=eq.\(grant.user.id.uuidString.lowercased())" + (wanted.isEmpty ? "" : filter)
            + "&order=name.asc,id.asc&limit=\(ContactPage.size + 1)&offset=\(page * ContactPage.size)"
        let rows: [Contact] = try await database(.get, path, grant: grant)
        return ContactPage(contacts: Array(rows.prefix(ContactPage.size)), hasMore: rows.count > ContactPage.size)
    }

    func addContact(_ contact: Contact, grant: Grant) async throws {
        try await confirm(contact.id, database(.post, "/rest/v1/workspace_clients?select=id,name,email", grant: grant,
                                               body: contact, prefer: "return=representation"))
    }

    func changeContact(_ contact: Contact, grant: Grant) async throws {
        try await confirm(contact.id, database(.patch, Self.directory + "&id=eq.\(contact.id.uuidString.lowercased())", grant: grant,
                                               body: ["name": contact.name, "email": contact.email], prefer: "return=representation"))
    }

    /// Saved drafts keep the client's name. This cannot be undone.
    func deleteContact(_ id: UUID, grant: Grant) async throws {
        try await confirm(id, database(.delete, Self.directory + "&id=eq.\(id.uuidString.lowercased())", grant: grant,
                                       prefer: "return=representation"))
    }

    /// The database answers with the row it changed. No row means that nothing happened.
    private func confirm(_ id: UUID, _ rows: [Contact]) throws {
        guard rows.count == 1, rows[0].id == id else { throw APIError.server(404) }
    }

    // MARK: One client

    func client(_ id: UUID, grant: Grant) async throws -> ClientProfile {
        try await checked(id, vayad(.get, Self.path(id, "?today=" + Dates.today()), grant: grant))
    }

    func record(_ payment: ReceivedPayment, for client: UUID, grant: Grant) async throws -> ClientProfile {
        try await checked(client, vayad(.post, Self.path(client, "/payments?today=" + Dates.today()), grant: grant, body: payment))
    }

    func removePayment(_ payment: UUID, of client: UUID, grant: Grant) async throws -> ClientProfile {
        let path = Self.path(client, "/payments/\(payment.uuidString.lowercased())?today=" + Dates.today())
        return try await checked(client, vayad(.delete, path, grant: grant))
    }

    func changeDesign(_ design: ClientDesign, of client: UUID, grant: Grant) async throws {
        try await vayad(.post, Self.path(client, "/design"), grant: grant, body: design)
    }

    /// Makes a design the usual one for the client with this name. A new name joins the directory.
    func keepDesign(_ design: ClientDesign, for name: String, email: String = "", grant: Grant) async throws -> UUID {
        struct Request: Encodable { let client_name, client_email: String, design: ClientDesign }
        struct Answer: Decodable { let id: UUID }
        let answer: Answer = try await vayad(.post, "/api/v1/personal/clients/design", grant: grant,
                                             body: Request(client_name: name, client_email: email, design: design))
        return answer.id
    }

    private func checked(_ id: UUID, _ profile: ClientProfile) throws -> ClientProfile {
        guard profile.id == id else { throw APIError.decoding }
        return profile
    }
}

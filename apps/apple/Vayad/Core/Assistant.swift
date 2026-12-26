import Foundation

/// The end of one chat and the few facts that shape an answer. There is no place in it for a client list, an
/// invoice or a bank detail.
struct ChatQuestion: Encodable, Equatable, Sendable {
    struct Turn: Encodable, Equatable, Sendable {
        enum Speaker: String, Encodable, Sendable { case person, aries }
        let by: Speaker
        let text: String

        static func person(_ text: String) -> Turn { Turn(by: .person, text: text) }

        /// An earlier answer. Terms are part of the talk, so that "make the second one shorter" makes sense.
        static func aries(_ text: String, card: AnswerCard? = nil) -> Turn {
            guard case .terms(let options) = card else { return Turn(by: .aries, text: text) }
            return Turn(by: .aries, text: text + options.map { "\n\($0.title): \($0.text)" }.joined())
        }
    }
    /// What this account can use besides the cards that everybody gets.
    enum Extra: String, Encodable, Sendable { case design, reminders }

    static let questionLimit = 1000
    private static let turnLimit = 12
    private static let textLimit = 1500
    /// The service reads at most 16 kB, so the oldest messages of a long chat stay behind.
    private static let byteLimit = 14_000

    let messages: [Turn]
    let currency: String
    let today: String
    let can: [Extra]

    /// `chat` ends with the person's new message. Earlier messages that hold a private detail are left out. A new one
    /// that does is refused, with words for the person.
    init(_ chat: [Turn], currency: String, today: String = Dates.today(), canDesign: Bool) throws {
        guard let last = chat.last, last.by == .person,
              !last.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        else { throw APIError.validation(String(localized: "Write a message first.")) }
        guard last.text.utf16.count <= Self.questionLimit else {
            throw APIError.validation(String(localized: "Use at most \(Self.questionLimit) characters."))
        }
        guard !PrivateDetails.found(in: last.text) else { throw APIError.validation(PrivateDetails.warning) }
        var turns = chat.filter { !$0.text.isEmpty && !PrivateDetails.found(in: $0.text) }.suffix(Self.turnLimit).map {
            Turn(by: $0.by, text: Self.printable($0.text).cut(to: Self.textLimit))
        }
        while turns.count > 1, try AccountService.json(turns).count > Self.byteLimit { turns.removeFirst() }
        messages = turns
        self.currency = currency
        self.today = today
        can = canDesign ? [.design, .reminders] : [.reminders]
    }

    /// The service refuses control characters other than a tab and a new line.
    private static func printable(_ text: String) -> String {
        text.replacingOccurrences(of: #"[\x00-\x08\x0b-\x1f\x7f]"#, with: " ", options: .regularExpression)
    }
}

/// What Aries AI answered: words, and at most one card.
struct ChatAnswer: Decodable, Equatable, Sendable {
    let text: String
    /// Nil when there is none, or when it is a kind that this version of the app doesn't know. The words still show.
    let card: AnswerCard?
    /// The words could read as if something was sent, paid or deleted. The screen then adds `AnswerCard.nothingDone`.
    let nothing_done: Bool

    private enum CodingKeys: CodingKey { case source, text, card, nothing_done }

    init(from decoder: any Decoder) throws {
        let answer = try decoder.container(keyedBy: CodingKeys.self)
        text = try answer.decode(String.self, forKey: .text)
        nothing_done = try answer.decode(Bool.self, forKey: .nothing_done)
        card = try? answer.decode(AnswerCard.self, forKey: .card)
        guard try answer.decode(String.self, forKey: .source) == "model", text.unicodeScalars.count <= 1500,
              !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { throw APIError.decoding }
    }
}

/// Something in an answer that the person can open and check. A card never does anything by itself.
enum AnswerCard: Hashable, Sendable {
    static let nothingDone = String(localized: "Aries can’t send, issue, pay or delete anything. Nothing was changed.")

    /// One line of a draft. The numbers are plain decimals in the person's own currency.
    struct Draft: Decodable, Hashable, Sendable {
        let client, description, quantity, unit, unit_price: String
    }
    struct Terms: Decodable, Hashable, Sendable {
        let title, text: String
    }
    struct Reminder: Decodable, Hashable, Sendable {
        enum When: String, Decodable, Sendable { case before, on, after }
        let when: When
        let days: Int
    }
    enum Page: String, Decodable, Sendable { case invoices, clients, templates, automation }

    case draft(Draft)
    case terms([Terms])
    /// A look that the person can send to the design service.
    case design(String)
    case reminders([Reminder])
    case page(Page)
}

extension AnswerCard: Decodable {
    private enum Kind: String, Decodable { case draft, terms, design, reminders, page }
    private enum CodingKeys: CodingKey { case kind, options, description, steps, page }

    init(from decoder: any Decoder) throws {
        let card = try decoder.container(keyedBy: CodingKeys.self)
        switch try card.decode(Kind.self, forKey: .kind) {
        case .draft: self = .draft(try Draft(from: decoder))
        case .terms: self = .terms(try card.decode([Terms].self, forKey: .options))
        case .design: self = .design(try card.decode(String.self, forKey: .description))
        case .reminders: self = .reminders(try card.decode([Reminder].self, forKey: .steps))
        case .page: self = .page(try card.decode(Page.self, forKey: .page))
        }
        guard isSound else { throw APIError.decoding }
    }

    /// The service checked the card. It is checked again here, because the person is about to use it.
    private var isSound: Bool {
        switch self {
        case .draft(let line):
            return line.client.isLine(0...120) && line.description.isLine(1...120) && line.unit.isLine(0...16)
                && line.quantity.isDecimal(#"(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,3})?"#)
                && line.unit_price.isDecimal(#"(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,4})?"#)
        case .terms(let options):
            return (1...3).contains(options.count) && options.allSatisfy(\.isSound)
        case .design(let look):
            return look.isFilled(3...240)
        case .reminders(let steps):
            return (1...5).contains(steps.count) && steps.allSatisfy { (0...90).contains($0.days) && ($0.days == 0) == ($0.when == .on) }
        case .page:
            return true
        }
    }
}

extension AnswerCard.Terms {
    var isSound: Bool { title.isLine(1...60) && text.isFilled(1...1000) }
}

private extension String {
    func isFilled(_ length: ClosedRange<Int>) -> Bool {
        length.contains(unicodeScalars.count) && (length.lowerBound == 0 || !trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
    }

    func isLine(_ length: ClosedRange<Int>) -> Bool {
        isFilled(length) && !unicodeScalars.contains { $0.value < 0x20 || $0.value == 0x7F }
    }

    func isDecimal(_ pattern: String) -> Bool {
        range(of: "^(?:\(pattern))\\z", options: .regularExpression) != nil
    }
}

/// The choices behind a request for terms. There is no field for free text, so nothing private can be in it.
struct TermsBrief: Encodable, Equatable, Sendable {
    enum Deposit: String, Encodable, CaseIterable, Sendable { case none, quarter, half, full }
    enum Subject: String, Encodable, CaseIterable, Sendable { case late_payment, changes, refunds, delivery, ownership }
    enum Tone: String, Encodable, CaseIterable, Sendable { case friendly, plain, formal }

    var business: BusinessCategory
    /// Two letters, such as "PH".
    var country: String
    var deposit = Deposit.none
    var subjects: Set<Subject> = []
    var tone = Tone.friendly

    /// The service needs a deposit or at least one subject to write about.
    var isReady: Bool { deposit != .none || !subjects.isEmpty }
}

/// What a person says is wrong with something that AI made.
struct AnswerReport: Encodable, Equatable, Sendable {
    enum Feature: String, Encodable, Sendable { case chat, terms, design, background }
    enum Reason: String, Encodable, CaseIterable, Sendable { case offensive, unsafe, wrong, other }
    private static let answerLimit = 4000
    static let noteLimit = 300

    let feature: Feature
    let reason: Reason
    let note: String
    let answer: String

    init(_ feature: Feature, answer: String, reason: Reason, note: String = "") {
        self.feature = feature
        self.reason = reason
        self.note = note.cut(to: Self.noteLimit)
        self.answer = answer.cut(to: Self.answerLimit)
    }
}

/// Aries AI. The person allows it first, because their messages go to an AI provider. Nothing is created, sent or
/// scheduled by these requests.
extension AccountService {
    /// The service gives the provider 22 seconds.
    private static let patience: TimeInterval = 30

    func askAries(_ question: ChatQuestion, grant: Grant) async throws -> ChatAnswer {
        try await vayad(.post, "/api/v1/assistant/chat", grant: grant, body: question, wait: Self.patience)
    }

    /// Up to three texts to choose from. The person can change the one they use.
    func writeTerms(_ brief: TermsBrief, grant: Grant) async throws -> [AnswerCard.Terms] {
        struct Answer: Decodable { let options: [AnswerCard.Terms] }
        let answer: Answer = try await vayad(.post, "/api/v1/assistant/terms", grant: grant, body: brief, wait: Self.patience)
        let options = answer.options.filter(\.isSound).prefix(3)
        guard !options.isEmpty else { throw APIError.decoding }
        return Array(options)
    }

    func report(_ report: AnswerReport, grant: Grant) async throws {
        try await vayad(.post, "/api/v1/assistant/report", grant: grant, body: report)
    }
}

extension APIError {
    /// Why Aries AI could not answer. What works on this device takes over.
    static func assistantWords(_ error: any Error) -> String {
        switch error as? APIError {
        case .offline: String(localized: "You are offline.")
        case .validation(let words): words
        case .server(401, _), .server(403, _): String(localized: "Sign in again to use Aries AI.")
        case .server(422, let words?): words
        case .server(429, _): String(localized: "The AI service has reached its limit. Try again later.")
        default: String(localized: "Aries AI is unavailable right now.")
        }
    }
}

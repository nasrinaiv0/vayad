import Foundation

/// What an answer can carry: something for the person to open and check. A card never does anything by itself.
enum ChatCard: Hashable, Sendable {
    case invoice(InvoiceIdea)
    /// An empty invoice, when nobody said who or what it is for.
    case blankInvoice
    case terms([AnswerCard.Terms])
    /// A look that the person can send to the design service.
    case design(String)
    case reminders([AnswerCard.Reminder])
    case page(AnswerCard.Page)

    init(_ card: AnswerCard, currency: String, asksCurrency: Bool = false) {
        switch card {
        case .draft(let line): self = .invoice(InvoiceIdea(line, currency: currency, asksCurrency: asksCurrency))
        case .terms(let options): self = .terms(options)
        case .design(let look): self = .design(look)
        case .reminders(let steps): self = .reminders(steps)
        case .page(let page): self = .page(page)
        }
    }

    /// Terms are part of the talk, so that "make the second one shorter" makes sense to Aries AI. Other cards stay here.
    fileprivate var spoken: AnswerCard? { if case .terms(let options) = self { .terms(options) } else { nil } }
}

/// Where a chat leads. The app closes the chat first and then opens it.
enum ChatStep: Equatable, Sendable {
    case newInvoice
    case invoice(InvoiceIdea)
    /// Wording for the invoice that is open.
    case terms(String)
    case page(AnswerCard.Page)
}

extension AnswerCard.Reminder {
    var words: String {
        switch when {
        case .on: String(localized: "On the due date")
        case .before: days == 1 ? String(localized: "1 day before the due date") : String(localized: "\(days) days before the due date")
        case .after: days == 1 ? String(localized: "1 day after the due date") : String(localized: "\(days) days after the due date")
        }
    }
}

/// One message of a chat.
struct ChatMessage: Identifiable, Codable, Equatable, Sendable {
    /// Who wrote an answer.
    enum Source: String, Codable, Sendable {
        /// Aries AI, after the person allowed it.
        case model
        /// Fixed rules on this device.
        case device
        /// Apple's model on this device.
        case reader
    }
    /// What "Try again" does: ask Aries AI the same thing, or make the same designs.
    enum Retry: Codable, Equatable, Sendable { case ask, design(String) }

    struct Answer: Codable, Equatable, Sendable {
        var text: String
        var source = Source.device
        var card: ChatCard?
        /// Why this device answered instead of Aries AI.
        var note: String?
        /// The words could read as if something was sent or paid. The app then says that nothing was.
        var nothingDone = false

        /// The words of an answer, with the wording of any terms in it, for copying and reporting.
        var words: String {
            guard case .terms(let options) = card else { return text }
            return text + options.map { "\n\n\($0.title)\n\($0.text)" }.joined()
        }
    }
    struct Designs: Codable, Equatable, Sendable {
        let look: String
        let made: DesignSet
        /// The one that shows.
        var index = 0
        var shown: TemplateSpec? { made.designs.indices.contains(index) ? made.designs[index] : made.designs.first }
    }
    enum Content: Codable, Equatable, Sendable {
        case person(String)
        case answer(Answer)
        case designs(Designs)
        case problem(String, retry: Retry?)
    }

    var id = UUID()
    var content: Content

    init(_ content: Content) { self.content = content }

    var isPerson: Bool { if case .person = content { true } else { false } }
    var isWrittenByAI: Bool {
        switch content {
        case .answer(let answer): answer.source == .model
        case .designs(let designs): designs.made.isMadeByAI
        case .person, .problem: false
        }
    }
    var card: ChatCard? { if case .answer(let answer) = content { answer.card } else { nil } }

    /// What it says, for search and for VoiceOver.
    var text: String {
        switch content {
        case .person(let text): text
        case .answer(let answer): answer.text
        case .designs(let designs): designs.look
        case .problem(let text, _): text
        }
    }

    /// The message as Aries AI hears it. A problem isn't part of the talk.
    fileprivate var turn: ChatQuestion.Turn? {
        switch content {
        case .person(let text): .person(text)
        case .answer(let answer): .aries(answer.text, card: answer.card?.spoken)
        case .designs(let designs): .aries("I made invoice designs: " + designs.made.designs.map(\.name).joined(separator: ", "))
        case .problem: nil
        }
    }
}

extension ChatMessage.Answer {
    /// Words without their card are still an answer.
    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        text = try record.decode(String.self, forKey: .text)
        source = try record.decode(ChatMessage.Source.self, forKey: .source)
        card = (try? record.decodeIfPresent(ChatCard.self, forKey: .card)) ?? nil
        note = try record.decodeIfPresent(String.self, forKey: .note)
        nothingDone = try record.decode(Bool.self, forKey: .nothingDone)
    }
}

struct Chat: Identifiable, Equatable, Sendable {
    /// What a chat is for. In a design chat each message describes a look; anywhere else nothing goes to the design service.
    enum Mode: String, Codable, Sendable { case general, design }

    static let messageLimit = 60
    static let titleLimit = 60

    var id = UUID()
    /// The person's own name for it.
    var name: String?
    var mode = Mode.general
    /// The look of the last designs, which the next message changes.
    var look = ""
    var changedAt = Date()
    var messages: [ChatMessage] = []

    /// The person's own name, or the first thing they wrote, on one line.
    var title: String {
        if let name { return name }
        guard let first = messages.first(where: \.isPerson) else {
            return mode == .design ? String(localized: "New design") : String(localized: "New chat")
        }
        let line = first.text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return line.utf16.count > Self.titleLimit ? line.cut(to: Self.titleLimit - 1).trimmed + "…" : line
    }

    /// The last thing the person wrote, and the talk up to it.
    var asked: (text: String, turns: [ChatQuestion.Turn])? {
        guard let place = messages.lastIndex(where: \.isPerson) else { return nil }
        return (messages[place].text, messages[...place].compactMap(\.turn))
    }

    /// Looks in the name of a chat and in everything that was written in it.
    func matches(_ search: String) -> Bool {
        let words = search.trimmed
        return words.isEmpty || title.localizedCaseInsensitiveContains(words)
            || messages.contains { $0.text.localizedCaseInsensitiveContains(words) }
    }

    /// Today shows the time, this week the day, and anything older the date.
    func when(now: Date = Date(), locale: Locale = .current, zone: TimeZone = .current) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = zone
        var style = Date.FormatStyle(locale: locale, timeZone: zone)
        if calendar.isDate(changedAt, inSameDayAs: now) { style = style.hour().minute() }
        else if now.timeIntervalSince(changedAt) < 6 * 86_400 { style = style.weekday(.wide) }
        else { style = style.day().month(.abbreviated).year() }
        return changedAt.formatted(style)
    }
}

/// Three designs made from a description, or Vayad's own when the design service couldn't make any.
struct DesignSet: Codable, Equatable, Sendable {
    enum Source: String, Codable, Sendable { case openrouter, built_in }
    let source: Source
    let designs: [TemplateSpec]
    let note: String

    var isMadeByAI: Bool { source == .openrouter }

    init(source: Source, designs: [TemplateSpec], note: String) {
        self.source = source
        self.designs = designs
        self.note = note
    }

    init(from decoder: any Decoder) throws {
        let answer = try decoder.container(keyedBy: CodingKeys.self)
        source = try answer.decode(Source.self, forKey: .source)
        designs = try answer.decode([TemplateSpec].self, forKey: .designs)
        note = try answer.decode(String.self, forKey: .note)
        guard (1...3).contains(designs.count) else { throw APIError.decoding }
    }
}

/// Only the look, the kind of business and its colours. Never a name, a client or an amount.
struct DesignWish: Encodable, Equatable, Sendable {
    let use: String
    let category: String
    let style = "classic"
    let palette_hint: [String]
    let count = 3
    let description: String
    /// The person asked for AI designs. Without this the description never leaves Vayad's service.
    let use_ai = true

    init(_ look: String, for business: BusinessProfile?) {
        use = (business?.use ?? .business).rawValue
        category = (business?.category ?? .other).rawValue
        palette_hint = business?.brandColours ?? []
        description = look.cut(to: AriesRequest.longestLook)
    }
}

extension AccountService {
    /// Up to three designs. It takes longer than an answer in a chat.
    func drawDesigns(_ wish: DesignWish, grant: Grant) async throws -> DesignSet {
        try await vayad(.post, "/api/v1/designs/generate", grant: grant, body: wish, wait: 40)
    }
}

extension AnswerReport {
    /// A picture can't go with a report, so a design is told by its name, its colors and what was asked for.
    static func words(for design: TemplateSpec, look: String) -> String {
        let palette = design.palette
        return "\(design.name)\nAsked for: \(look)\nLayout: \(design.layout.rawValue)\nColors: "
            + [palette.primary, palette.secondary, palette.metal, palette.paper].joined(separator: ", ")
    }
}

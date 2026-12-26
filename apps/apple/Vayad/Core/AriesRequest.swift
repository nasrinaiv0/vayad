import Foundation

/// What a message asks for, read with fixed rules on this device. They are the rules of the web app
/// (apps/web/src/features/chat/proposal.ts). Reading a message issues, sends and changes nothing.
enum AriesRequest: Equatable, Sendable {
    case invoice(InvoiceIdea)
    /// A look for an invoice, such as "sage leaves with gold lines".
    case design(String)
    case page(AnswerCard.Page)
    case unknown

    static let longestLook = 240

    /// "3 hours of design at 1,500": the quantity, its unit, the work and the price of one.
    private static let line = #"(\d+(?:\.\d{1,3})?)\s*(hours?|hrs?|h|days?|weeks?|months?|pcs?|pieces?|items?|units?|sessions?|pages?)?"#
        + #"(?:\s+of\s+([\p{L}][\p{L}\- ]{1,60}?))?\s*(?:x|×|\bat|@)\s*(?:₱|php|\$|usd|€|eur|£|gbp)?\s*(\d(?:[\d,]*\d)?(?:\.\d{1,2})?)"#
    private static let marked = #"(?:₱|php|\$|€|£)\s*(\d(?:[\d,]*\d)?(?:\.\d{1,2})?)"#
    private static let unit = #"\b(hours?|hrs?|days?|weeks?|months?|pcs?|pieces?|items?|units?|sessions?|pages?)\b"#
    /// A name stops at a number, a comma or the next part of the sentence.
    private static let name = #"([\p{L}][\p{L}\p{N}&'’.\- ]{1,60}?)(?=[,.;:]|\s+\d|\s+(?:at|x|×|for|due)\b|\s*$)"#
    private static let work = #"\b(?:a|an|the)\s+([\p{L}\- ]{3,40}?)\s+(?:invoice|bill|estimate)\b"#
    private static let asksForInvoice = #"\b(?:create|make|write|draft|new|prepare|bill)\b"#
    private static let namesInvoice = #"\b(?:invoice|bill|estimate|quote|draft)\b"#

    /// "Design a sage template" asks for a look. A price or quantity still means an invoice.
    private static let wantsDesign = #"^\s*(?:please\s+)?(?:re)?design\b|\b(?:create|make|build|generate|draw|paint|new|want|need)\b[^.]*\b(?:templates?|backgrounds?|letterhead)\b"#
    private static let beforeLook = #"^\s*(?:please\s+)?(?:(?:can|could) you\s+)?(?:i (?:want|need)\s+)?(?:create|make|build|generate|draw|paint|(?:re)?design)?\s*(?:me\s+)?(?:(?:an?|the|my|new)\b)?\s*"#

    static func read(_ message: String, clients: [String] = [], currencies: [String] = DraftDefaults.currencies,
                     today: Date = Date(), locale: Locale = .current) -> AriesRequest {
        let text = String(message.replacingOccurrences(of: #"[\x00-\x1f]"#, with: " ", options: .regularExpression).prefix(500))
        let amount = text.groups(line), price = text.group(marked)
        if amount == nil, price == nil, text.has(wantsDesign) {
            let look = text.replacingOccurrences(of: beforeLook, with: "", options: [.regularExpression, .caseInsensitive])
            return .design(look.trimmed.cut(to: longestLook))
        }
        if amount != nil || (text.has(namesInvoice) && text.has(asksForInvoice)) {
            return .invoice(invoice(text, amount, price, clients: clients, currencies: currencies, today: today, locale: locale))
        }
        if text.has(#"\b(?:remind|reminder|automat|follow[- ]?up|schedule)"#) { return .page(.automation) }
        if text.has(#"\b(?:overdue|unpaid|outstanding|invoices?)\b"#) { return .page(.invoices) }
        if text.has(#"\b(?:client|customer)s?\b"#) { return .page(.clients) }
        if text.has(#"\btemplates?\b"#) { return .page(.templates) }
        return .unknown
    }

    /// Everything goes through InvoiceIdea, which only keeps what stands in the message and asks about the rest.
    private static func invoice(_ text: String, _ amount: [String?]?, _ price: String?, clients: [String], currencies: [String],
                                today: Date, locale: Locale) -> InvoiceIdea {
        let known = clients.first { !$0.isEmpty && !InvoiceIdea.typed($0, in: text).isEmpty }
        let called = text.group(#"\bfor\s+"# + name) ?? text.group(#"^\s*(?:please\s+)?(?:invoice|bill|charge)\s+(?!for\b)"# + name)
        let plain: Set = ["new", "draft", "quick", "simple", "first", "next", "blank"]
        let job = amount?[2] ?? text.group(work).flatMap { plain.contains($0.lowercased()) ? nil : $0 }
        let raw = RawInvoice(client: known ?? called ?? "", items: [
            .init(description: job ?? "", quantity: amount?[0] ?? "", unit: amount?[1] ?? text.group(unit) ?? "", price: amount?[3] ?? price ?? "")])
        guard var idea = InvoiceIdea.grounded(raw, in: text, currencies: currencies, today: today, locale: locale) else {
            return InvoiceIdea(client: "", items: [], currency: nil, termsDays: nil, checks: [.client, .item])
        }
        idea.client = known ?? idea.client.titled
        for index in idea.items.indices {
            if idea.items[index].description.isEmpty {
                idea.items[index].description = String(localized: "Services")
                idea.checks.removeAll { $0 == .item }
            } else { idea.items[index].description = idea.items[index].description.titled }
        }
        return idea
    }

    /// Whether a sentence is worth reading as an invoice: it asks for one, or it names a price. A question never is,
    /// because "What should I charge a new client?" wants an answer.
    static func isBilling(_ message: String) -> Bool {
        guard message.has(#"\b(?:invoice|bill|charge)\b"#), !message.contains("?") else { return false }
        let hasNumber = message.contains(where: \.isNumber)
        if message.has(#"\b(?:template|design|background)"#), !hasNumber { return false }
        return hasNumber || message.has(#"^\s*(?:please\s+)?(?:create|make|write|draft|new|prepare|invoice|bill|charge)\b"#)
    }

    /// The service allows a description of a look only. Checking here explains it before anything is sent.
    static func lookProblem(_ look: String) -> String? {
        look.has(#"@|://|\bwww\.|(?:\d[\s().-]?){7,}"#)
            ? String(localized: "Describe the look only. Leave out email addresses, links and long numbers.") : nil
    }

    /// The service reads one short description, so a change ("make it darker") is sent together with the look it changes.
    static func refined(_ before: String, with change: String) -> String {
        let next = change.trimmed.cut(to: longestLook), room = longestLook - next.utf16.count - 2
        guard !before.isEmpty, room >= 12 else { return next }
        return before.cut(to: room).replacingOccurrences(of: #"[.\s]+$"#, with: "", options: .regularExpression) + ". " + next
    }
}

/// What Aries can say without the AI service. The words are those of the web app (deviceAnswers.ts), for real invoices.
struct DeviceAnswer: Equatable, Sendable {
    /// The ways to begin. Each is answered here at once, so a first tap never waits and never sends anything.
    enum Start: CaseIterable, Sendable {
        case invoice, reminders, brainstorm

        var words: String {
            switch self {
            case .invoice: String(localized: "Write an invoice")
            case .reminders: String(localized: "Plan reminders")
            case .brainstorm: String(localized: "Brainstorm with me")
            }
        }
    }

    let text: String
    var card: ChatCard?
    /// This device understood the message, so nothing has to be sent for it.
    var isClear = false

    static let usualReminders = ChatCard.reminders([.init(when: .before, days: 3), .init(when: .on, days: 0), .init(when: .after, days: 7)])
    private static var tellMe: String {
        String(localized: "Tell me who it’s for, what you did and the price. For example: Invoice for Horizon Studio, 3 hours x 1500.")
    }

    /// The answer to a way to begin, or to a question about Vayad that has one answer.
    static func known(_ message: String) -> DeviceAnswer? {
        let asked = message.trimmed.lowercased()
        switch asked {
        case Start.invoice.words.lowercased():
            return DeviceAnswer(text: tellMe, isClear: true)
        case Start.reminders.words.lowercased():
            return DeviceAnswer(text: String(localized: "Most clients pay after a friendly nudge. This plan is a good start, and you can change every step."),
                                card: usualReminders, isClear: true)
        case Start.brainstorm.words.lowercased():
            return DeviceAnswer(text: String(localized: "What do you want to think through? It could be a price, a difficult client, a new service or your next step."),
                                isClear: true)
        default: return nil
        }
    }

    init(text: String, card: ChatCard? = nil, isClear: Bool = false) {
        self.text = text
        self.card = card
        self.isClear = isClear
    }

    init(to message: String, _ request: AriesRequest) {
        if let known = Self.known(message) { self = known; return }
        if case .invoice(let idea) = request {
            if idea.isBlank {
                // "Create an invoice" and nothing else. A longer message may say more than these rules can read.
                self.init(text: Self.tellMe, card: .blankInvoice, isClear: message.split(whereSeparator: \.isWhitespace).count <= 5)
            } else {
                self.init(text: Self.invoiceWords, card: .invoice(idea), isClear: idea.isPlain && !message.contains("?"))
            }
        } else if message.has(#"\b(?:terms|polic(?:y|ies)|refunds?|cancell?ations?|late fees?|deposits?)\b"#) {
            self.init(text: String(localized: "Here is some ready-made wording. You can edit it after you add it."), card: .terms(TermsWording.fitting(message)))
        } else if message.has(#"\b(?:remind(?:ers?)?|follow[- ]?ups?|chase)\b"#), !Self.wantsPage(message) {
            self.init(text: String(localized: "These are common times to remind a client."), card: Self.usualReminders)
        } else if case .page(let page) = request {
            self.init(text: String(localized: "I can take you there."), card: .page(page), isClear: Self.wantsPage(message))
        } else {
            self.init(text: String(localized: "On this device I can fill in an invoice from one sentence, offer ready-made terms and open pages."))
        }
    }

    static var invoiceWords: String { String(localized: "Here is your invoice to check.") }

    private static func wantsPage(_ message: String) -> Bool {
        message.has(#"^\s*(?:please\s+)?(?:show|open|find|go to|take me to|where (?:is|are)|see|browse)\b"#)
    }
}

extension InvoiceIdea {
    /// One item with a price, and nothing in the message left unread. Two jobs in one sentence need more understanding
    /// than fixed rules have.
    var isPlain: Bool {
        items.count == 1 && items[0].price != nil && !checks.contains {
            switch $0 {
            case .unused, .quantity, .due, .price: true
            case .client, .item, .currency: false
            }
        }
    }
}

extension TermsWording {
    /// Three ready-made texts, the ones that answer the question first.
    static func fitting(_ question: String) -> [AnswerCard.Terms] {
        // In the order of `readyMade`.
        let about = [#"\bsimple\b|\bshort\b"#, #"\bdeposits?\b|\bdown ?payments?\b"#, #"\bchanges?\b|\bextras?\b|\brevisions?\b|\bscope\b"#,
                     #"\blate\b|\boverdue\b"#, #"\brefunds?\b|\bcancel"#, #"\bdeliver|\bshipping\b"#, #"\bown|\bcopyright\b|\brights\b|\busage\b"#]
        let ranked = zip(readyMade, about).map { option, words in (option: option, fits: question.has(words)) }
        return Array((ranked.filter(\.fits) + ranked.filter { !$0.fits }).map(\.option).prefix(3))
    }
}

private extension String {
    func has(_ pattern: String) -> Bool { range(of: pattern, options: [.regularExpression, .caseInsensitive]) != nil }

    /// The groups of the first match, or nil without a match.
    func groups(_ pattern: String) -> [String?]? {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive),
              let match = regex.firstMatch(in: self, range: NSRange(startIndex..., in: self)) else { return nil }
        return (1..<match.numberOfRanges).map { Range(match.range(at: $0), in: self).map { String(self[$0]) } }
    }

    /// What the first group of the first match holds.
    func group(_ pattern: String) -> String? { groups(pattern)?.first ?? nil }

    /// "horizon studio" as "Horizon Studio". Capitals that were typed stay.
    var titled: String {
        split(separator: " ").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }
}

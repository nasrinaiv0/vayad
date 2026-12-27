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

    /// Stands for any currency sign or code while the parts of a sentence are looked up.
    private static let money = "¤"
    private static let units = #"(hours?|hrs?|h|days?|weeks?|months?|pcs?|pieces?|items?|units?|sessions?|pages?)"#
    /// "1500,20 pages" can be two numbers, so it is not guessed. A number never starts or stops inside a longer one: 45 of 45 414 or of 45’414 is no price.
    private static let number = #"(?<!\d[.,\s'’]?)(?!\d+,\d\d\s*(?:"# + units.replacingOccurrences(of: "(", with: "(?:") + #")\b)(\d[\d.,]*\d|\d)(?![\d.,]*\d|[\s'’]\d{3}\b|\s?%|k\b)"#
    private static let quantity = #"(?<![\d.,])(\d{1,3}(?:,\d{3})+|\d+(?:\.\d{1,3}|,\d{1,2})?)\s*"#
    private static let ofWork = #"(?:\b\s*of\s+([\p{L}][\p{L}\- ]{1,60}?))?"#
    /// "3 hours of design at 1,500": the quantity, its unit, the work and the price of one.
    private static let line = quantity + units + "?" + ofWork + #"\s*(?:x|×|\bat\b|@)\s*"# + money + #"?\s*"# + number
    private static let amount = quantity + units + #"\b"# + ofWork + #"(?=\s*(?:[,.;x×@]|at\b|$))"#
    private static let marked = money + #"\s*"# + number + "|" + number + #"\s?"# + money
    /// One number at the end, as in "for the website, 45000".
    private static let atTheEnd = #"(?:^|[,:=–]|\b(?:for|at|is|total|price)\b)\s*"# + number + #"\s*[.!]?\s*$"#
    /// Or right after the name, as in "charge Dirk 500 for a poster".
    private static let afterName = lead + #"\s+"# + number + #"(?=\s*(?:[,.;!]|for\b|$))"#
    private static let perUnit = #"(?:\bper\s+|/\s?)"# + units + #"\b"#
    /// A name stops at a number, a comma or the next part of the sentence.
    private static let name = #"([\p{L}][\p{L}\p{N}&'’.\- ]{1,60}?)(?=[,.;:!?]|\s+[\d×@"# + money + #"]|\s+(?:at|x|for|due|net|payable|within)\b|\s*$)"#
    /// "Invoice Dirk …". Words that follow "invoice" without being anyone's name are left out.
    private static let lead = #"^\s*(?:please\s+)?(?:invoice|bill|charge(?=.*\d))\s+(?:to\s+)?(?!(?:for|to|of|me|us|is|are|it|an?|the|my|our|list|history|status|numbers?|numbering|"#
        + #"templates?|designs?|layouts?|settings|page|details|totals?|terms|polic(?:y|ies)|reminders?|payments?|titles?|logos?|colou?rs?|currency|tax|help|pdf|copy|"#
        + #"drafts?|and|or|due|overdue|paid|unpaid)\b)"# + name
    private static let startsWithInvoice = #"^\s*(?:please\s+)?(?:invoice|bill)\s+for\s+[\p{L}]"#
    /// When it is due is read by `SentenceNumbers`. Its numbers are no price.
    private static let due = #"[,;]?\s*\b(?:(?:and|is)\s+)?(?:due|payable|net|within)\b(?:\s+(?:in|within|on|by|at|upon|the|next|of|receipt|today|tomorrow|now|days?|weeks?|months?|"#
        + #"(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|[a-z]+(?=\s+(?:days?|weeks?|months?)\b)|\d[\d./-]*(?:st|nd|rd|th)?)\b)*"#
    private static let work = #"\b(?:an?|the)\s+([\p{L}\- ]{3,40}?)\s+(?:invoice|bill|estimate)\b"#
    private static let asksForInvoice = #"\b(?:create|make|write|draft|new|prepare|bill)\b"#
    private static let namesInvoice = #"\b(?:invoice|bill|estimate|quote|draft)\b"#

    /// "Design a sage template" asks for a look. A price or quantity still means an invoice.
    private static let wantsDesign = #"^\s*(?:please\s+)?(?:re)?design\b|\b(?:create|make|build|generate|draw|paint|new|want|need)\b[^.]*\b(?:templates?|backgrounds?|letterhead)\b"#
    private static let beforeLook = #"^\s*(?:please\s+)?(?:(?:can|could) you\s+)?(?:i (?:want|need)\s+)?(?:create|make|build|generate|draw|paint|(?:re)?design)?\s*(?:me\s+)?(?:(?:an?|the|my|new)\b)?\s*"#

    static func read(_ message: String, clients: [String] = [], currencies: [String] = DraftDefaults.currencies, usual: String = "",
                     today: Date = Date(), locale: Locale = .current) -> AriesRequest {
        let text = String(message.replacingOccurrences(of: #"[\x00-\x1f]"#, with: " ", options: .regularExpression).prefix(500))
        let parts = parts(of: text, currencies), isBilling = [line, lead, startsWithInvoice].contains { parts.has($0) }
        if !isBilling, !parts.has(marked), text.has(wantsDesign) {
            let look = text.replacingOccurrences(of: beforeLook, with: "", options: [.regularExpression, .caseInsensitive])
            return .design(look.trimmed.cut(to: longestLook))
        }
        if isBilling || (text.has(namesInvoice) && text.has(asksForInvoice)) {
            return .invoice(invoice(text, parts, clients: clients, currencies: currencies, usual: usual, today: today, locale: locale))
        }
        if text.has(#"\b(?:remind|reminder|automat|follow[- ]?up|schedule)"#) { return .page(.automation) }
        if text.has(#"\b(?:overdue|unpaid|outstanding|invoices?)\b"#) { return .page(.invoices) }
        if text.has(#"\b(?:client|customer)s?\b"#) { return .page(.clients) }
        if text.has(#"\btemplates?\b"#) { return .page(.templates) }
        return .unknown
    }

    /// The sentence with one mark for every currency and without the words about when it is due.
    private static func parts(of text: String, _ currencies: [String]) -> String {
        let codes = "(?:" + (InvoiceIdea.everyday + currencies.map { "(?-i:\($0))" }).joined(separator: "|") + ")"
        return text.replacingOccurrences(of: #"(?<![\p{L}])"# + codes + #"(?=\s?\d)|(?<=\d)(\s?)"# + codes + #"(?![\p{L}])|\p{Sc}"#, with: "$1" + money,
                                         options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: due, with: "", options: [.regularExpression, .caseInsensitive])
    }

    /// Who it is for, and the work when the sentence says "for" twice. The person's own clients come first.
    private static func parties(_ text: String, _ clients: [String]) -> (client: String, isOwn: Bool, work: String?) {
        let own = clients.filter { !InvoiceIdea.typed($0, in: text).isEmpty }.sorted { $0.count > $1.count }
        func ownIn(_ words: String) -> String? {
            own.first { !InvoiceIdea.typed($0, in: words).isEmpty || $0.lowercased().hasPrefix(words.lowercased()) }
        }
        let jobs = text.all(#"\bfor\s+"# + name)
        if let called = text.group(lead) {
            let known = ownIn(called)
            return (known ?? called, known != nil, jobs.first)
        }
        if let at = jobs.firstIndex(where: { ownIn($0) != nil }), let known = ownIn(jobs[at]) {
            return (known, true, jobs.enumerated().first { $0.offset != at }?.element)
        }
        if let known = own.first { return (known, true, jobs.first) }
        return (jobs.first ?? "", false, jobs.dropFirst().first)
    }

    /// Everything goes through InvoiceIdea, which only keeps what stands in the message and asks about the rest.
    private static func invoice(_ text: String, _ parts: String, clients: [String], currencies: [String], usual: String,
                                today: Date, locale: Locale) -> InvoiceIdea {
        let (client, isOwn, job) = parties(parts, clients)
        // A number in a client's name is no amount.
        let shown = InvoiceIdea.typed(client, in: parts), hidden = shown.replacingOccurrences(of: #"\d"#, with: "_", options: .regularExpression)
        let sums = shown.isEmpty ? parts : parts.replacingOccurrences(of: shown, with: hidden)
        let whole = sums.groups(line)
        let single = whole == nil ? sums.groups(marked)?.compactMap { $0 }.first ?? sums.group(atTheEnd) ?? sums.groups(afterName)?.last ?? nil : nil
        let count = whole ?? (single == nil ? sums.groups(amount) : nil)
        let plain: Set = ["new", "draft", "quick", "simple", "first", "next", "blank"]
        let named = parts.group(work).flatMap { plain.contains($0.lowercased()) ? nil : $0 }
        let raw = RawInvoice(client: client, items: [
            .init(description: (count?[2] ?? named ?? job)?.withoutArticle ?? "", quantity: count?[0] ?? "", unit: count?[1] ?? sums.group(perUnit) ?? "",
                  price: whole?[3] ?? single ?? "")])
        guard var idea = InvoiceIdea.grounded(raw, in: text, currencies: currencies, usual: usual, today: today, locale: locale) else {
            return InvoiceIdea(client: "", items: [], currency: nil, termsDays: nil, checks: [.client, .item])
        }
        idea.client = isOwn ? client : idea.client.titled
        for index in idea.items.indices {
            if idea.items[index].description.isEmpty {
                idea.items[index].description = String(localized: "Services")
                idea.checks.removeAll { $0 == .item }
            } else { idea.items[index].description = idea.items[index].description.titled }
        }
        let words = ([idea.client] + idea.items.map(\.description)).joined(separator: " ")
        idea.checks.removeAll { if case .unused(let number) = $0 { !InvoiceIdea.typed(number, in: words).isEmpty } else { false } }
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
        String(localized: "Tell me who it’s for, what you did and the price. For example: Invoice for Dirk, 3 hours x 1500.")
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

    /// `ai` is whether Aries AI could answer, now or after the person allows it.
    init(to message: String, _ request: AriesRequest, ai: Bool = true) {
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
        } else if case .page(let page) = request, Self.namesPage(message) {
            self.init(text: String(localized: "I can take you there."), card: .page(page), isClear: Self.wantsPage(message))
        } else {
            let here = String(localized: "On this device I can write an invoice from one sentence, offer ready-made terms and open pages.")
            self.init(text: here + " " + (ai ? String(localized: "Other questions need Aries AI.")
                : String(localized: "Other questions need Aries AI, which isn’t available right now.")))
        }
    }

    static var invoiceWords: String { String(localized: "Here is your invoice to check.") }
    /// For someone who asks for a new design where none can be made.
    static var noDesigns: DeviceAnswer {
        DeviceAnswer(text: String(localized: "I can’t make new designs right now. There are ready-made ones in Templates."), card: .page(.templates), isClear: true)
    }

    /// "Overdue invoices" names a page. "How do I raise my price with an old client?" only mentions one.
    private static func namesPage(_ message: String) -> Bool {
        wantsPage(message) || (!message.contains("?") && message.split(whereSeparator: \.isWhitespace).count <= 3)
    }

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

    /// What the first group of every match holds.
    func all(_ pattern: String) -> [String] {
        guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else { return [] }
        return regex.matches(in: self, range: NSRange(startIndex..., in: self)).compactMap { Range($0.range(at: 1), in: self).map { String(self[$0]) } }
    }

    /// What the first group of the first match holds.
    func group(_ pattern: String) -> String? { groups(pattern)?.first ?? nil }

    /// "the website" as "website".
    var withoutArticle: String {
        replacingOccurrences(of: #"^\s*(?:an?|the|my|our|your|his|her|their|some)\s+"#, with: "", options: [.regularExpression, .caseInsensitive])
    }

    /// "horizon studio" as "Horizon Studio". Capitals that were typed stay.
    var titled: String {
        split(separator: " ").map { $0.prefix(1).uppercased() + $0.dropFirst() }.joined(separator: " ")
    }
}

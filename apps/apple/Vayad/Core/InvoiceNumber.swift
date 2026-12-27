import Foundation

/// Counts invoices the way their owner writes them: INV-0103 is followed by INV-0104. The database (number_parts) and
/// the web app (numberRule.ts) count by the same rule.
enum InvoiceNumber {
    static let first = "INV-0001"
    static let most = 80

    /// The number after this one, written the same way. Empty when an invoice has no room for it.
    static func after(_ last: String) -> String {
        guard let parts = Parts(last) else { return first }
        let next = parts.before + oneMore(parts.digits) + parts.after
        return next.unicodeScalars.count > most ? "" : next
    }

    /// Whether both are written the same way and the first one is higher.
    static func isHigher(_ number: String, than other: String) -> Bool {
        guard let one = Parts(number), let two = Parts(other), one.before.lowercased() == two.before.lowercased(),
              one.after.lowercased() == two.after.lowercased() else { return false }
        let digits = [one.digits, two.digits].map { String($0.drop { $0 == "0" }) }
        return digits[0].count == digits[1].count ? digits[0] > digits[1] : digits[0].count > digits[1].count
    }

    /// An account doesn't know the numbers that went out before it, or without being saved. This device does.
    static func nextFree(_ counted: String, last: String) -> String {
        let own = after(last)
        return !last.isEmpty && (counted == first || isHigher(own, than: counted)) ? own : counted
    }

    /// Another invoice of the account has the number already.
    static func isUsed(_ error: any Error) -> Bool {
        guard case .server(_, let words)? = error as? APIError else { return false }
        return words == "This invoice number is already used. Choose another one."
    }

    /// A number can have more digits than any integer.
    private static func oneMore(_ digits: String) -> String {
        guard let place = digits.lastIndex(where: { $0 != "9" }) else { return "1" + String(repeating: "0", count: digits.count) }
        let raised = String((digits[place].wholeNumberValue ?? 0) + 1), nines = digits.distance(from: place, to: digits.endIndex) - 1
        return digits[..<place] + raised + String(repeating: "0", count: nines)
    }

    /// What stands before the counted digits, the digits, and what follows them. The last digits count, unless they are
    /// the year: 12/2026, FV 004/2026 and 5/12/2026, which is number, month and year. INV-2026-2045 has its year already.
    private struct Parts {
        let before, digits, after: String

        init?(_ number: String) {
            guard let last = Self.split(number) else { return nil }
            let isYear = last.digits.wholeMatch(of: #/20[2-9][0-9]/#) != nil
            guard isYear, last.before.firstMatch(of: #/(?:^|[^0-9])20[2-9][0-9](?:[^0-9]|$)/#) == nil,
                  let counted = Self.beforeMonth(last.before) ?? Self.split(last.before) else { (before, digits, after) = last; return }
            (before, digits, after) = (counted.before, counted.digits, counted.after + last.digits + last.after)
        }

        private typealias Split = (before: String, digits: String, after: String)

        private static func split(_ text: String) -> Split? {
            guard let found = text.wholeMatch(of: #/(.*[^0-9])?([0-9]+)([^0-9]*)/#) else { return nil }
            return (String(found.1 ?? ""), String(found.2), String(found.3))
        }

        /// 5/12/ has the number first and then the month, between two equal signs.
        private static func beforeMonth(_ text: String) -> Split? {
            guard let found = text.wholeMatch(of: #/(.*[^0-9])?([0-9]+)(([\/.\-])(?:0?[1-9]|1[0-2])([\/.\-]))/#), found.4 == found.5 else { return nil }
            return (String(found.1 ?? ""), String(found.2), String(found.3))
        }
    }
}

extension AccountService {
    /// The next free number of the account, or an empty text when there is no room for one. It is taken only when an
    /// invoice with it is saved.
    func nextInvoiceNumber(_ grant: Grant) async throws -> String {
        struct Answer: Decodable { let number: String }
        let answer: Answer = try await vayad(.get, "/api/v1/personal/invoices/next-number", grant: grant)
        guard answer.number.unicodeScalars.count <= InvoiceNumber.most else { throw APIError.decoding }
        return answer.number
    }
}

/// The number and the title of the open invoice. A new one gets the next number by itself. It shows on the page but
/// isn't an edit, so it stays the next free one until the invoice is saved.
extension DraftStore {
    /// Not in the account yet. An invoice that was saved without a number never gets one silently.
    var isNew: Bool { saved == nil && pending == nil }

    /// The number a new invoice would get, or nil while it isn't known. An account counts all its saved invoices. What
    /// went out unsaved, and everything without an account that counts, is counted on this device.
    var nextNumber: String? {
        if savesInAccount { return counted.map { InvoiceNumber.nextFree($0, last: lastNumber) } }
        return premium && capabilities == nil ? nil : InvoiceNumber.after(lastNumber)
    }

    /// What to offer in place of the number that is there now, or nil when there is nothing to offer.
    var offeredNumber: String? {
        let own = fields.number.trimmed
        guard let nextNumber, !nextNumber.isEmpty, nextNumber != own, isNumberUsed || (own.isEmpty && !isNew) else { return nil }
        return nextNumber
    }
    var isNumberUsed: Bool { !usedNumber.isEmpty && fields.number.trimmed == usedNumber }

    /// Asks the account for the next number while this invoice has none, or one that is taken.
    func countInvoices() async {
        guard savesInAccount, isNumberUsed || fields.number.trimmed.isEmpty else { return }
        guard let number = try? await service.nextInvoiceNumber(grant), !ended else { return }
        counted = number
    }

    /// A number the person typed or chose.
    func use(number: String) {
        fields.number = number
        // The words about the used number are answered now.
        if !usedNumber.isEmpty, !isNumberUsed, case .failed = cloud { cloud = .idle }
    }

    /// The invoice leaves this device, so its number is taken and the next one counts on from it.
    func keepNumber() {
        let number = printed.number.trimmed
        guard !number.isEmpty else { return }
        give(number)
        count(from: number)
    }

    /// Before the first save. A new invoice never stays without a number.
    func takeNumber() async throws {
        guard isNew, fields.number.trimmed.isEmpty else { return }
        let draft = identity
        let number: String
        if let counted { number = counted } else { number = try await service.nextInvoiceNumber(grant) }
        guard identity == draft, !ended else { throw CancellationError() }
        give(InvoiceNumber.nextFree(number, last: lastNumber))
    }

    /// Nil is "Invoice". The next new invoice starts with the same title.
    func use(title: String?) {
        fields.title = title
        usualTitle = fields.title
    }
}

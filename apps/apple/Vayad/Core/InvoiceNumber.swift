import Foundation

/// Counts invoices the way their owner writes them: INV-0103 is followed by INV-0104. The service and the web app
/// (nextNumber.ts) count by the same rule.
enum InvoiceNumber {
    static let first = "INV-0001"
    static let most = 80

    static func after(_ last: String) -> String {
        // What stands before the last run of digits, the digits, and what follows them.
        guard let parts = last.wholeMatch(of: #/(.*[^0-9])?([0-9]{1,15})([^0-9]*)/#), let count = Int(parts.2) else { return first }
        let digits = String(count + 1)
        return String(parts.1 ?? "") + String(repeating: "0", count: max(0, parts.2.count - digits.count)) + digits + String(parts.3)
    }

    /// Another invoice of the account has the number already.
    static func isUsed(_ error: any Error) -> Bool {
        guard case .server(409, let words)? = error as? APIError else { return false }
        return words == "This invoice number is already used. Choose another one."
    }
}

extension AccountService {
    /// The next free number of the account. It is taken only when an invoice with it is saved.
    func nextInvoiceNumber(_ grant: Grant) async throws -> String {
        struct Answer: Decodable { let number: String }
        let answer: Answer = try await vayad(.get, "/api/v1/personal/invoices/next-number", grant: grant)
        guard !answer.number.trimmed.isEmpty, answer.number.unicodeScalars.count <= InvoiceNumber.most else { throw APIError.decoding }
        return answer.number
    }
}

/// The number and the title of the open invoice. A new one gets the next number by itself. It shows on the page but
/// isn't an edit, so it stays the next free one until the invoice is saved.
extension DraftStore {
    /// Not in the account yet. An invoice that was saved without a number never gets one silently.
    var isNew: Bool { saved == nil && pending == nil }

    /// The number a new invoice would get, or nil while it isn't known. An account counts all its saved invoices.
    /// Without one the count is kept on this device.
    var nextNumber: String? {
        if savesInAccount { return counted }
        return premium && capabilities == nil ? nil : InvoiceNumber.after(lastNumber)
    }

    /// What to offer in place of the number that is there now, or nil when there is nothing to offer.
    var offeredNumber: String? {
        let own = fields.number.trimmed
        guard let nextNumber, nextNumber != own, isNumberUsed || (own.isEmpty && !isNew) else { return nil }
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
        var number = counted ?? ""
        if number.isEmpty { number = try await service.nextInvoiceNumber(grant) }
        guard identity == draft, !ended else { throw CancellationError() }
        give(number)
    }

    /// Nil is "Invoice". The next new invoice starts with the same title.
    func use(title: String?) {
        fields.title = title
        usualTitle = fields.title
    }
}

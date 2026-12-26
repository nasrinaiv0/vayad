import Foundation

extension DraftExportPermit {
    /// Hands over `value` only when the draft, the account and the plan still allow it, before and after `confirm`.
    func release<Value: Sendable>(_ value: Value, after confirm: @Sendable () async throws -> Void) async throws -> Value {
        try whileValid {}
        try await confirm()
        try Task.checkCancellation()
        return try whileValid { value }
    }
}

@MainActor extension NativeAccount {
    /// The last check before an invoice goes out: the plan, and then the account keeps the invoice with its number.
    func letGo(of draft: DraftStore, _ permit: DraftExportPermit) async throws {
        try await confirmShare()
        guard await draft.keepFirst() else {
            shareNotice = draft.isNumberUsed ? String(localized: "Nothing was sent. Choose another invoice number first.")
                : String(localized: "Nothing was sent. There is a newer version of this invoice.")
            throw CancellationError()
        }
        guard permit.isValid else {
            shareNotice = String(localized: "Nothing was sent, because the invoice just got its number. Send it again.")
            throw CancellationError()
        }
    }

    /// Hands over a part of the invoice, or nil when it has to stay. `shareNotice` then says why.
    func release<Value: Sendable>(_ value: Value, of draft: DraftStore, _ permit: DraftExportPermit) async -> Value? {
        shareNotice = ""
        do {
            return try await permit.release(value) { [self] in try await letGo(of: draft, permit) }
        } catch {
            if shareNotice.isEmpty { shareNotice = String(localized: "This invoice changed. Close this and send it again.") }
            return nil
        }
    }
}

@MainActor extension DraftStore {
    /// "Invoice INV-0042", or the person's own title in place of "Invoice".
    var documentName: String { InvoiceWords.name(title: printed.title, number: printed.number) }
    /// The name of its file, without ".pdf".
    var documentFile: String { InvoiceWords.file(number: printed.number) }

    /// The invoice in words, for a chat. Every amount comes from the service.
    var invoiceText: String? {
        guard let totals = amounts else { return nil }
        let fields = printed, sender = fields.sender.name.trimmed, client = clientName.trimmed, reference = fields.reference.trimmed
        var head = [documentName]
        if !sender.isEmpty { head.append("From: " + sender) }
        if !client.isEmpty { head.append("Bill to: " + client) }
        if !reference.isEmpty { head.append("Reference: " + reference) }
        let lines = zip(form.items, totals.lines).map { item, amounts in
            let quantity = item.unit.isEmpty ? item.quantity : "\(item.quantity) \(item.unit)"
            return "\(item.description) · \(quantity) × \(totals.currency) \(item.unit_price) · \(amounts.words(currency: totals.currency))"
        }
        let due = ["Total due: " + Money.format(string: totals.total, currency: totals.currency), "Due date: " + Printed.day(form.due)]
        let extras = fields.custom.sorted { $0.key < $1.key }.map { $0.key + ": " + $0.value }
        let payment = [PaymentMethod.text(fields.methods), fields.extraWords.trimmed].filter { !$0.isEmpty }
        let parts = [head, lines, due, extras, [notes.trimmed], payment].map { $0.joined(separator: "\n") }
        return parts.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }
}

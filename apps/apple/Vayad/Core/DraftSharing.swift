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

@MainActor extension DraftStore {
    /// "Estimate INV-0042". Without a number it is a draft estimate.
    var documentName: String {
        let number = printed.number.trimmed.replacing(#/[\/\\:]/#, with: "-").fitted(to: 60)
        return number.isEmpty ? "Draft estimate" : "Estimate " + number
    }

    /// The draft in words, for a chat. Every amount comes from the service.
    var estimateText: String? {
        guard let totals = amounts else { return nil }
        let fields = printed
        var words = ["Vayad draft estimate"]
        if !clientName.trimmed.isEmpty { words.append("Bill to: " + clientName.trimmed) }
        if !fields.sender.name.trimmed.isEmpty { words.append("From: " + fields.sender.name.trimmed) }
        if !fields.reference.trimmed.isEmpty { words.append("Reference: " + fields.reference.trimmed) }
        for (item, amounts) in zip(form.items, totals.lines) {
            let quantity = item.unit.isEmpty ? item.quantity : "\(item.quantity) \(item.unit)"
            words.append("\(item.description) · \(quantity) × \(totals.currency) \(item.unit_price) · \(amounts.estimateDetail(currency: totals.currency))")
        }
        if !notes.trimmed.isEmpty { words.append(notes.trimmed) }
        words += fields.custom.sorted { $0.key < $1.key }.map { $0.key + ": " + $0.value }
        words.append("Draft total: \(Money.format(string: totals.total, currency: totals.currency))")
        words.append("Draft estimate — not a tax invoice. No payment obligation is created.")
        return words.joined(separator: "\n")
    }
}

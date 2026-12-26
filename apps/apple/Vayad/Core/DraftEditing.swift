import Foundation

/// How a draft says it can be paid. It holds the payment methods and one text. The standard page prints only the
/// text, so the methods are repeated in it. A design prints the methods itself, and there the text holds the rest.
extension DraftFields {
    private static let most = 1000

    /// What the person wrote besides their payment methods.
    var extraWords: String {
        let repeated = PaymentMethod.text(methods)
        if repeated.isEmpty { return payment }
        if payment.trimmed == repeated { return "" }
        return payment.hasPrefix(repeated + "\n\n") ? String(payment.dropFirst(repeated.count + 2)) : payment
    }

    /// The most that can be written besides the methods.
    var extraLimit: Int { max(0, Self.most - PaymentMethod.text(methods).unicodeScalars.count - 2) }

    mutating func pay(with next: [PaymentMethod], extra: String) {
        let repeated = PaymentMethod.text(next)
        methods = next
        if extra.trimmed.isEmpty { payment = repeated }
        else { payment = look.design == nil && !repeated.isEmpty ? repeated + "\n\n" + extra : extra }
        payment = payment.fitted(to: Self.most)
    }

    /// Another look for this invoice. The payment text follows, because only the standard page repeats the methods.
    mutating func wear(_ design: TemplateSpec?, background: String?) {
        let extra = extraWords
        look.design = design
        look.background = design == nil ? nil : background
        look.catalog_template = nil
        pay(with: methods, extra: extra)
    }

    /// Follows a change of the saved methods: new and changed ones are on, and removed ones are off.
    mutating func follow(saved before: [PaymentMethod], to after: [PaymentMethod]) {
        let kept = after.filter { methods.contains($0) || !before.contains($0) }
        let own = methods.filter { !before.contains($0) && !after.contains($0) }
        pay(with: Array((own + kept).prefix(PaymentMethod.most)), extra: extraWords)
    }
}

/// What the editor's pages do with the draft.
@MainActor extension DraftStore {
    /// One new line at the end. Nil when the invoice is full.
    func addLine() -> UUID? {
        guard lines.count < DraftForm.mostLines else { return nil }
        let line = DraftLine.empty(currency: currency)
        lines.append(line)
        return line.id
    }

    /// Takes a line away and tells where it was. An invoice keeps at least one line.
    @discardableResult func removeLine(_ id: UUID) -> (line: DraftLine, index: Int)? {
        guard lines.count > 1, let index = lines.firstIndex(where: { $0.id == id }) else { return nil }
        return (lines.remove(at: index), index)
    }

    func restore(_ line: DraftLine, at index: Int) {
        guard lines.count < DraftForm.mostLines, !lines.contains(where: { $0.id == line.id }) else { return }
        lines.insert(line, at: min(index, lines.count))
    }

    /// A line that was added and left empty would print as an item without a price.
    func dropIfBlank(_ id: UUID?) {
        guard let id, lines.first(where: { $0.id == id })?.isBlank == true else { return }
        removeLine(id)
    }

    /// The name above the invoice. It is kept for later invoices too.
    func nameSender(_ name: String) {
        senderName = name
        guard form.fields != nil || fields.sender.name != name else { return }
        fields.sender.name = name
        fields.look.sender_label = name
    }

    /// The logo of a business comes from its details, so another one is for this invoice only.
    func useLogo(_ next: InvoiceLogo?) {
        if !premium || profile.profile?.logo.isEmpty != false { logo = next }
        guard fields.look.logo_png != next?.dataURL else { return }
        fields.look.logo_png = next?.dataURL
    }

    /// Someone from the directory. With Premium their own design is looked up, and used only while this is still their
    /// invoice with the look it had then. True when their design came along.
    func choose(_ contact: Contact) async -> Bool {
        choose(DraftClient(name: contact.name, email: contact.email))
        guard premium else { return false }
        form.designOf = contact.name
        let look = fields.look, draft = identity
        guard let client = try? await service.client(contact.id, grant: grant), identity == draft, clientName == contact.name else { return false }
        form.designOf = nil
        guard let design = client.design, fields.look == look else { return false }
        choose(DraftClient(name: contact.name, email: contact.email, design: design))
        return true
    }

    /// The design of this client is still unknown here, so this invoice says nothing about it.
    var isDesignUnread: Bool { form.designOf.map { $0.caseInsensitiveCompare(clientName.trimmed) == .orderedSame } ?? false }

    /// The chat knows a client by name only. Their email address and design come from the directory.
    func lookUpClient(in contacts: [LocalContact]) async {
        let name = clientName
        func isTheirs(_ other: String) -> Bool { other.caseInsensitiveCompare(name) == .orderedSame }
        guard !name.isEmpty else { return }
        guard premium else {
            if let known = contacts.first(where: { isTheirs($0.name) }) { choose(DraftClient(name: known.name, email: known.email)) }
            return
        }
        form.designOf = name
        let draft = identity
        guard let page = try? await service.contacts(matching: name, grant: grant), identity == draft, clientName == name else { return }
        let known = page.contacts.filter { isTheirs($0.name) }
        // Two clients with one name: nobody can tell which design is meant.
        if known.count == 1, let contact = known.first, fields.customer.email.isEmpty { _ = await choose(contact) }
        else if known.isEmpty, !page.hasMore { form.designOf = nil }
    }
}

extension DraftLine {
    /// "3 month × ₱4,000.00 · −10% · tax 12%"
    func detail(currency: String) -> String {
        let shown = Money.format(string: Money.price(unitPrice, currency: currency), currency: currency)
        // A price that can't be read yet is shown as it was typed.
        let price = shown == "—" ? currency + " " + (unitPrice.isEmpty ? "0" : unitPrice) : shown
        var parts = [[Money.grouped(quantity), unit].filter { !$0.isEmpty }.joined(separator: " ") + " × " + price]
        if discountPercent != "0", !discountPercent.isEmpty { parts.append("−" + Money.grouped(discountPercent) + "%") }
        if !discountAmount.isEmpty { parts.append("−" + Money.format(string: discountAmount, currency: currency)) }
        if taxPercent != "0", !taxPercent.isEmpty {
            parts.append(taxIncluded ? String(localized: "tax \(Money.grouped(taxPercent))% included") : String(localized: "tax \(Money.grouped(taxPercent))%"))
        }
        return parts.joined(separator: " · ")
    }
}

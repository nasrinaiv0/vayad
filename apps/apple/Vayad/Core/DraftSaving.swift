import Foundation

/// How the open draft stands in the person's account.
enum CloudState: Equatable {
    case idle, saving, saved
    /// Someone saved a newer revision in the meantime, for example on another device.
    case conflict
    case failed(String)
}

/// Premium keeps drafts in the account, with the rules of the web app (cloudDrafts.ts): every save is a new revision,
/// an unchanged draft is not sent, an unanswered save goes out again as it was, and nothing newer is overwritten.
extension DraftStore {
    /// Reads what the plan and the service allow now, and the business profile that new invoices start from.
    /// Pages that show the draft call it when they appear.
    func follow(premium paid: Bool, service current: AccountService) async {
        service = current
        premium = paid
        guard paid else {
            capabilities = nil
            profile = .ready(nil)
            return
        }
        async let allowed = try? current.capabilities(grant)
        await loadProfile()
        if let answer = await allowed { capabilities = answer }
        await countInvoices()
    }

    func loadProfile() async {
        guard premium else { return }
        do { profile = try await .ready(service.businessProfile(grant)) } catch {
            // Keep the details that are already on the page when a later check fails.
            if case .ready = profile { return }
            if !(error is CancellationError) { profile = .failed(error.localizedDescription) }
        }
    }

    /// There is a name or a logo for the invoices, on this device or in the account.
    var hasBusinessName: Bool {
        !senderName.trimmed.isEmpty || logo != nil || profile.profile.map { !$0.name.trimmed.isEmpty || !$0.logo.isEmpty } == true
    }

    /// Changes the business in the account. A first change brings the name and logo along that this device already has,
    /// so the web app never finds a business without a name.
    func changeBusiness(_ change: (inout BusinessProfile) -> Void) async throws {
        profile = try await .ready(service.changeProfile(grant) {
            if $0.name.trimmed.isEmpty, $0.logo.isEmpty {
                $0.name = senderName
                $0.logo = logo?.dataURL ?? ""
            }
            change(&$0)
        })
    }

    /// The draft shows the business as it is now. Without that, a page would leave out the person's own details.
    var knowsBusiness: Bool {
        guard premium, form.fields == nil else { return true }
        if case .ready = profile { return true }
        return false
    }

    var savesInAccount: Bool { premium && capabilities?.completeDrafts == true }
    /// Everything on the draft is in the account.
    var isSaved: Bool { pending == nil && saved != nil && saved?.content == content }
    /// Another draft may take the place of this one without a question.
    var isSafeToReplace: Bool { isBlank || isSaved }

    /// What a client would miss on the page, in the order of the page.
    var missing: [MissingPart] {
        let lines = form.lines
        let items: [MissingPart] = lines.count == 1 && lines[0].isBlank ? [.item]
            : lines.allSatisfy { Money.decimal(string: $0.unitPrice, digits: 4) ?? 1 == 0 } ? [.price] : []
        return (clientName.trimmed.isEmpty ? [.client] : []) + items
    }
    /// Only an invoice without any item can't go out: something may well cost nothing.
    var canGoOut: Bool { !missing.contains(.item) }
    var canSave: Bool { savesInAccount && knowsBusiness && amounts != nil && !exceedsSavedPriceLimit && cloud != .saving && cloud != .conflict }

    // MARK: Opening

    /// Opens a saved draft in the place of this one. An earlier revision opens as the start of a new draft.
    func open(_ id: UUID) async throws {
        guard let draft = try await service.openDraft(id, grant: grant) else {
            throw APIError.validation(String(localized: "This record holds prices only. Open it under Older records in Invoices."))
        }
        show(draft)
    }

    /// A new draft with the same client, items and look. It has no number yet and starts today.
    func duplicate(_ id: UUID) async throws {
        guard let draft = try await service.openDraft(id, grant: grant) else {
            throw APIError.validation(String(localized: "This record holds prices only. Open it under Older records in Invoices."))
        }
        copy(DraftForm(draft.content), opened: draft.content)
    }

    func duplicate() { copy(form, opened: opened) }

    private func copy(_ form: DraftForm, opened: DraftContent?) {
        var next = form
        next.issued = Dates.today()
        next.fields?.number = ""
        replace(with: next, opened: opened)
    }

    /// A very old record holds only a currency, quantities and prices. The rest is for the person to complete.
    func openPrices(_ draft: SavedDraft) {
        var next = DraftForm(currency: draft.currency, days: DraftDefaults.read().termsDays)
        next.lines = draft.items.map { DraftLine(quantity: $0.quantity, unitPrice: $0.unit_price) }
        next.pricesOnly = true
        replace(with: next)
    }

    private func show(_ draft: OpenedDraft) {
        var next = DraftForm(draft.content)
        // An earlier version becomes a new invoice, and the number stays with the one it came from.
        if !draft.isLatest { next.fields?.number = "" }
        replace(with: next, opened: draft.content)
        guard draft.isLatest else { return }
        saved = SavedLink(id: draft.id, content: content)
        flush()
    }

    // MARK: Saving

    /// Saves in the background, for example when the editor closes. It never asks and never overwrites.
    func autosave() async {
        guard canSave, !isBlank, !isSaved else { return }
        await save()
    }

    /// Saves this draft as the next revision. True when all of it is in the account.
    @discardableResult func save() async -> Bool {
        guard canSave, !ended else { return false }
        let draft = identity
        cloud = .saving
        do {
            try await takeNumber()
            if let unanswered = pending { try await commit(unanswered, draft) }
            if saved?.content != content {
                let next = PendingDraft(content, after: saved)
                pending = next
                guard flush() else {
                    pending = nil
                    throw APIError.validation(String(localized: "This device couldn’t keep a copy, so nothing was sent. Free some space and try again."))
                }
                try await commit(next, draft)
            }
            guard identity == draft else { return false }
            cloud = isSaved ? .saved : .idle
            return isSaved
        } catch {
            guard identity == draft, !ended else { return false }
            refused(error)
            return false
        }
    }

    /// The invoice is about to go out, so its number is taken and the account keeps it first. False when the person has
    /// to choose: another invoice has the number, or there is a newer version. A weak connection doesn't hold it back.
    func keepFirst() async -> Bool {
        if canSave, !isSaved { await save() }
        guard !isNumberUsed, cloud != .conflict else { return false }
        // Saving has counted it. Sending an older invoice again doesn't set the count back.
        if !savesInAccount || saved == nil { keepNumber() }
        return true
    }

    private func commit(_ save: PendingDraft, _ draft: UUID) async throws {
        try await service.commit(save, grant: grant)
        // The person may have opened something else meanwhile. This revision is in the list then.
        guard identity == draft, !ended else { throw CancellationError() }
        // An older invoice that is saved again doesn't set the count back.
        let number = save.content.draft_number ?? "", counts = saved == nil || InvoiceNumber.isHigher(number, than: lastNumber)
        saved = SavedLink(id: save.id, content: save.content)
        pending = nil
        counted = nil
        usedNumber = ""
        form.pricesOnly = false
        if counts { count(from: number) }
        flush()
    }

    private func refused(_ error: any Error) {
        let status = (error as? APIError)?.status
        // Another invoice has this number. The person chooses one, and the next free one is offered.
        if InvoiceNumber.isUsed(error) {
            usedNumber = (pending?.content.draft_number ?? fields.number).trimmed
            pending = nil
            counted = nil
            cloud = .failed(String(localized: "Choose another invoice number, then save again."))
            flush()
            Task { await countInvoices() }
            return
        }
        // The service will never take this one. The next save starts from what is typed then.
        if status == 413 || status == 422 {
            pending = nil
            flush()
        }
        cloud = status == 409 && saved != nil ? .conflict : error is CancellationError ? .idle : .failed(APIError.draftWords(error))
    }

    /// Saving also makes this look the client's usual one. Says what happened, or nil when there is no client.
    func keepLookForClient() async -> String? {
        let name = form.client.trimmed, look = printed.look
        guard isSaved, !name.isEmpty, look.catalog_template == nil else { return nil }
        if isDesignUnread { return String(localized: "New invoices for \(name) keep their earlier design.") }
        do {
            _ = try await service.keepDesign(ClientDesign(design: look.design, background: look.background), for: name,
                                             email: fields.customer.email, grant: grant)
            return String(localized: "New invoices for \(name) start with this design.")
        } catch { return String(localized: "New invoices for \(name) keep their earlier design.") }
    }

    // MARK: A newer revision

    func latest() async throws -> OpenedDraft {
        guard let saved else { throw APIError.server(404) }
        return try await service.latestDraft(saved.id, grant: grant)
    }

    /// Keeps what is typed here. The next save follows the revision that the person just looked at.
    func keepMine(over latest: OpenedDraft) {
        saved = SavedLink(id: latest.id, content: DraftForm(latest.content).content(DraftFields(latest.content), over: latest.content))
        pending = nil
        cloud = .idle
        flush()
    }

    func useLatest(_ latest: OpenedDraft) { show(latest) }

    /// A saved draft was deleted from the list. What was typed after its last save stays, as a new draft.
    func forget(_ id: UUID) {
        guard saved?.id == id else { return }
        if isSaved { return startBlank() }
        saved = nil
        pending = nil
        cloud = .idle
        flush()
    }

    /// Deletes the open draft with its earlier revisions from the account, and then from this device.
    func deleteSaved() async throws {
        guard let saved else { return }
        try await service.deleteDraft(saved.id, grant: grant)
        startBlank()
    }
}

/// Something the review found missing on an invoice.
enum MissingPart: Hashable, Sendable { case client, item, price }

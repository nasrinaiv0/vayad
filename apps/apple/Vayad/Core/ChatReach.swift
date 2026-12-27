import Foundation

/// What an account can use, and how to ask Vayad's service. Without one, Aries answers from this device only.
struct ChatReach: Sendable {
    var person: UUID?
    var currency = DraftDefaults.read().currency
    /// Asks Aries AI. Nil when this account can't, or when the service doesn't offer it now.
    var ask: (@Sendable (ChatQuestion) async throws -> ChatAnswer)?
    /// Makes designs from a description. Nil when that isn't offered.
    var draw: (@Sendable (String) async throws -> DesignSet)?
    /// Makes a picture behind one design from the same description. Nil when that isn't offered.
    var paint: (@Sendable (String, TemplateSpec) async throws -> PaintedBackground)?
}

extension DraftStore {
    var chatReach: ChatReach {
        var reach = ChatReach(person: owner)
        // The service checks the plan again with every request.
        guard premium, let capabilities else { return reach }
        let service = service, grant = grant, business = profile.profile
        if capabilities.aiAssistant { reach.ask = { try await service.askAries($0, grant: grant) } }
        if capabilities.aiDesigns { reach.draw = { try await service.drawDesigns(DesignWish($0, for: business), grant: grant) } }
        if capabilities.aiBackgrounds { reach.paint = { try await service.paintBackground(BackgroundWish($0, on: $1, for: business), grant: grant) } }
        return reach
    }
}

extension ChatStore {
    /// Reads the person's own client names. When that fails, an invoice simply keeps the name as it was typed.
    func meetClients(of account: NativeAccount) async {
        guard account.premium else { return clients = account.contacts.map(\.name) }
        guard let grant = account.grant, let names = try? await account.service.clientNames(grant: grant) else { return }
        clients = names
    }
}

extension AccountService {
    /// The names in the person's client directory, so that an invoice from a chat can match one. They stay on this device.
    func clientNames(grant: Grant) async throws -> [String] {
        struct Row: Decodable { let name: String }
        let path = "/rest/v1/workspace_clients?select=name&workspace_id=is.null&owner_id=eq.\(grant.user.id.uuidString.lowercased())"
            + "&order=name.asc&limit=500"
        let rows: [Row] = try await database(.get, path, grant: grant)
        return rows.map(\.name)
    }

    /// What an invoice from a chat comes to before tax. The service works it out, never the chat. Nil without a price.
    func subtotal(of idea: InvoiceIdea, usual: String, grant: Grant) async throws -> String? {
        guard let (currency, lines) = idea.lines(usual: usual) else { return nil }
        var form = DraftForm(currency: currency, days: 0)
        form.lines = lines
        return Money.format(string: try await totals(currency: currency, items: form.items, grant: grant).subtotal, currency: currency)
    }
}

import Foundation
import Observation

/// What the search can do besides finding something, with the words of the web app
/// (apps/web/src/features/search/SearchDialog.tsx).
enum SearchAction: String, CaseIterable, Identifiable, Sendable {
    case resume, newInvoice, invoices, templates, clients, reminders, help
    var id: Self { self }

    var title: String {
        switch self {
        case .resume: String(localized: "Continue your invoice")
        case .newInvoice: String(localized: "New invoice")
        case .invoices: String(localized: "View invoices")
        case .templates: String(localized: "Browse invoice templates")
        case .clients: String(localized: "Find a client")
        case .reminders: String(localized: "Automated reminders")
        case .help: String(localized: "Help Center")
        }
    }

    var detail: String {
        switch self {
        case .resume: String(localized: "Pick up where you stopped")
        case .newInvoice: String(localized: "Start writing")
        case .invoices: String(localized: "All your invoices")
        case .templates: String(localized: "Templates")
        case .clients: String(localized: "Clients")
        case .reminders: String(localized: "Payment reminders and follow-ups")
        case .help: String(localized: "Answers and support")
        }
    }

    /// Other words that people look for.
    private var keywords: String {
        switch self {
        case .resume: String(localized: "resume editing draft estimate")
        case .newInvoice: String(localized: "create editor draft estimate")
        case .invoices: String(localized: "saved drafts estimates documents archive")
        case .reminders: String(localized: "schedule rules if else follow up due date automation")
        case .templates, .clients, .help: ""
        }
    }

    func matches(_ words: String) -> Bool {
        words.isEmpty || [title, detail, keywords].contains { $0.localizedStandardContains(words) }
    }
}

/// An invoice that answers a search. `id` is its newest save, the one to open.
struct FoundInvoice: Decodable, Equatable, Identifiable, Sendable {
    let id: UUID
    let number: String?
    let client_name: String
    let currency: String
    let total: String

    var client: String { client_name.trimmed.isEmpty ? String(localized: "No client yet") : client_name }
    var name: String { number.flatMap { $0.trimmed.isEmpty ? nil : $0 } ?? String(localized: "No number yet") }
    var amount: String { Money.format(string: total, currency: currency) }
}

enum SearchResult: Equatable, Identifiable {
    case client(Contact), invoice(FoundInvoice), action(SearchAction), setting(SettingsMatch, in: SettingsSection)

    var id: String {
        switch self {
        case .client(let contact): "client " + contact.id.uuidString
        case .invoice(let invoice): "invoice " + invoice.id.uuidString
        case .action(let action): "action " + action.rawValue
        case .setting(let match, _): "setting \(match.page)"
        }
    }
}

struct SearchGroup: Equatable, Identifiable {
    enum Kind: CaseIterable { case clients, invoices, actions, settings }
    let id: Kind
    let results: [SearchResult]

    var title: String {
        switch id {
        case .clients: String(localized: "Clients")
        case .invoices: String(localized: "Invoices")
        case .actions: String(localized: "Actions")
        case .settings: String(localized: "Settings")
        }
    }
}

/// Looks through the person's own clients and invoices, the settings, and what Vayad can do.
@MainActor @Observable
final class SearchDesk {
    struct Found: Equatable {
        var clients = [Contact]()
        var invoices = [FoundInvoice]()
    }
    enum State: Equatable { case idle, loading, ready(Found), failed }

    static let most = 5
    /// A pause in typing, so the service isn't asked for every letter.
    static let pause = Duration.milliseconds(220)

    var words = ""
    private(set) var state = State.idle

    var asked: String { words.trimmed }

    /// Free keeps its clients on this device, so nothing is asked online.
    func look(onDevice clients: [ClientCard]) {
        let asked = asked
        guard !asked.isEmpty else { return state = .idle }
        let found = clients.filter { $0.name.localizedStandardContains(asked) || $0.email.localizedStandardContains(asked) }
        state = .ready(Found(clients: found.prefix(Self.most).map(Contact.init)))
    }

    /// The task of the page ends this as soon as the words change.
    func look(_ service: AccountService, _ grant: AccountService.Grant, withInvoices: Bool) async {
        let asked = asked
        guard !asked.isEmpty else { return state = .idle }
        state = .loading
        do {
            try await Task.sleep(for: Self.pause)
            async let byName = service.clients(withWords: asked, in: "name", grant: grant)
            async let byEmail = service.clients(withWords: asked, in: "email", grant: grant)
            async let invoices = withInvoices ? service.invoices(withWords: asked, grant: grant) : []
            var clients = try await byName
            let known = Set(clients.map(\.id))
            clients += try await byEmail.filter { !known.contains($0.id) }
            let found = Found(clients: Array(clients.prefix(Self.most)), invoices: Array(try await invoices.prefix(Self.most)))
            guard !Task.isCancelled else { return }
            state = .ready(found)
        } catch {
            guard !Task.isCancelled else { return }
            state = .failed
        }
    }

    /// In the order of the web app. Settings are offered once something was typed.
    func groups(premium: Bool, hasOpenInvoice: Bool, for asker: SettingsSearch.Asker) -> [SearchGroup] {
        let asked = asked
        var found = Found()
        if case .ready(let answer) = state, !asked.isEmpty { found = answer }
        let actions = SearchAction.allCases.filter {
            ($0 != .resume || hasOpenInvoice) && ($0 != .reminders || premium) && $0.matches(asked)
        }
        let settings = asked.isEmpty ? [] : SettingsSearch.find(asked, for: asker)
            .flatMap { group in group.matches.map { SearchResult.setting($0, in: group.section) } }
        let all: [(SearchGroup.Kind, [SearchResult])] = [
            (.clients, found.clients.map { .client($0) }), (.invoices, found.invoices.map { .invoice($0) }),
            (.actions, actions.map { .action($0) }), (.settings, Array(settings.prefix(Self.most)))
        ]
        return all.filter { !$0.1.isEmpty }.map { SearchGroup(id: $0.0, results: $0.1) }
    }
}

extension AccountService {
    private struct FoundInvoices: Decodable { let invoices: [FoundInvoice] }

    /// Words inside a path. Letters and digits stay, everything else is written as a code.
    private static func inPath(_ words: String) -> String { words.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? "" }

    fileprivate func clients(withWords words: String, in column: String, grant: Grant) async throws -> [Contact] {
        let wanted = Self.inPath(words.replacing(#/[\\_%]/#) { "\\" + $0.output })
        return try await database(.get, "/rest/v1/workspace_clients?select=id,name,email,phone&workspace_id=is.null"
            + "&owner_id=eq.\(grant.user.id.uuidString.lowercased())&\(column)=ilike.%25\(wanted)%25&order=name.asc,id.asc&limit=\(SearchDesk.most)", grant: grant)
    }

    /// The service looks at the client's name and the number of the invoice.
    fileprivate func invoices(withWords words: String, grant: Grant) async throws -> [FoundInvoice] {
        let wanted = Self.inPath(String(words.prefix(80)))
        let answer: FoundInvoices = try await vayad(.get, "/api/v1/personal/invoices?state=all&today=\(Dates.today())&find=\(wanted)", grant: grant)
        return answer.invoices
    }
}

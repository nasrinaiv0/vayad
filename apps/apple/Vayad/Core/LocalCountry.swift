import Foundation

/// The country a person works in. It is sent only with a request for terms, and it turns on no tax invoice or payment.
struct LocalCountry: Decodable, Hashable, Identifiable, Sendable {
    static let key = "vayad.country"
    static let first = "PH"

    let code: String
    let name: String
    var id: String { code }

    /// From the same contract as the web app and the service.
    static let available: [LocalCountry] = {
        struct Catalog: Decodable { let countries: [LocalCountry] }
        guard let url = Bundle.main.url(forResource: "catalog", withExtension: "json"),
              let data = try? Data(contentsOf: url), let catalog = try? JSONDecoder().decode(Catalog.self, from: data) else { return [] }
        return inOrder(catalog.countries)
    }()

    /// By name, the way people look for one. The catalog itself follows the codes.
    static func inOrder(_ all: [LocalCountry]) -> [LocalCountry] {
        all.sorted { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
    }

    static func name(of code: String) -> String { available.first { $0.code == code }?.name ?? code }

    /// The countries whose name or code has these letters. A code that matches exactly comes first.
    static func matching(_ question: String, in all: [LocalCountry] = available) -> [LocalCountry] {
        let asked = question.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !asked.isEmpty else { return all }
        let options: String.CompareOptions = [.caseInsensitive, .diacriticInsensitive]
        let found = all.filter { $0.code.range(of: asked, options: options.union(.anchored)) != nil || $0.name.range(of: asked, options: options) != nil }
        let exact = found.filter { $0.code.caseInsensitiveCompare(asked) == .orderedSame }
        return exact + found.filter { !exact.contains($0) }
    }
}

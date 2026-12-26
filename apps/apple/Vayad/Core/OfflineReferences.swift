import Foundation

/// These resources come from the same contracts as the web app and API.
/// Opening a document never needs an account, bearer token or network call.
private func reference<T: Decodable>(_ name: String, as: T.Type) -> T? {
    guard let url = Bundle.main.url(forResource: name, withExtension: "json"),
          let data = try? Data(contentsOf: url) else { return nil }
    return try? JSONDecoder().decode(T.self, from: data)
}

struct ReaderPage: Decodable {
    struct Section: Decodable, Hashable {
        let heading: String
        let body: String
    }
    let title: String
    let status: String?
    let version: String?
    let sections: [Section]
    static let bundled = PlatformWords.documents.flatMap { try? JSONDecoder().decode([String: ReaderPage].self, from: $0) }
}

struct LocalCurrency: Identifiable {
    let code: String
    let name: String
    let digits: Int
    var id: String { code }
    private struct Catalog: Decodable {
        struct Entry: Decodable {
            let code: String
            let name: String
            let minor_units: Int?
        }
        let currencies: [Entry]
    }

    static let available: [LocalCurrency] = {
        guard let catalog = reference("catalog", as: Catalog.self) else { return [] }
        return catalog.currencies.compactMap { entry in
            guard let digits = entry.minor_units, (0...4).contains(digits) else { return nil }
            return LocalCurrency(code: entry.code, name: entry.name, digits: digits)
        }
    }()

    private struct Region: Decodable { let currencies: [String] }
    private static let regions = reference("regions", as: [String: Region].self) ?? [:]

    /// What people in a country pay with most, when Vayad can count with it.
    static func used(in country: String) -> LocalCurrency? {
        (regions[country]?.currencies ?? []).lazy.compactMap { code in available.first { $0.code == code } }.first
    }
}

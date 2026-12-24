import Foundation

/// All that widgets and Siri can read: counts, a time, and amounts only when the person allowed them.
/// It never holds a client's name, an email address, an invoice line or a sign-in.
struct OwedSnapshot: Codable, Equatable, Sendable {
    struct Amount: Codable, Equatable, Sendable {
        let currency: String
        /// Written for display by the app. Nil when nothing is owed.
        let due: String?
        let overdue: String?
    }
    var premium: Bool
    var due: Int
    var overdue: Int
    var amounts: [Amount]?
    var savedAt: Date

    static let example = OwedSnapshot(premium: true, due: 3, overdue: 1, amounts: nil, savedAt: Date())
}

/// One small file in the space the app shares with its widgets. The app writes it. The widgets only read it.
struct OwedFile: Sendable {
    static let group = "group.com.nasrinai.vayad"
    let url: URL?

    init(folder: URL?) { url = folder?.appendingPathComponent("owed.json") }

    static var shared: OwedFile {
        #if os(iOS)
        OwedFile(folder: FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group))
        #else
        OwedFile(folder: nil)
        #endif
    }

    func read() -> OwedSnapshot? {
        guard let url, let data = try? Data(contentsOf: url), data.count < 65_536 else { return nil }
        return try? JSONDecoder().decode(OwedSnapshot.self, from: data)
    }

    /// Encrypted until the device is first unlocked after a restart, so a widget can still refresh behind the Lock Screen.
    func write(_ snapshot: OwedSnapshot) {
        guard let url, let data = try? JSONEncoder().encode(snapshot) else { return }
        #if os(iOS)
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
        #else
        try? data.write(to: url, options: .atomic)
        #endif
    }

    func erase() { if let url { try? FileManager.default.removeItem(at: url) } }
}

/// Only a widget can open these. Vayad does not register the scheme, and they carry no details.
enum WidgetLink {
    static let owed = URL(string: "vayad-widget://owed")!
    static let newInvoice = URL(string: "vayad-widget://new-invoice")!
}

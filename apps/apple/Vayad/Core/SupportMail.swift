import Foundation

/// A new message to the people behind Vayad. The mail app shows it first, and only the person sends it.
enum SupportMail {
    static let support = "support@nasrinai.com"
    static let privacy = "dpo@nasrinai.com"

    static func link(to address: String = support, subject: String, body: String = "") -> URL? {
        var parts = URLComponents()
        parts.scheme = "mailto"
        parts.path = address
        parts.queryItems = [URLQueryItem(name: "subject", value: subject)] + (body.isEmpty ? [] : [URLQueryItem(name: "body", value: body)])
        return parts.url
    }

    static func contact() -> URL? { link(subject: String(localized: "Vayad account, billing or privacy")) }

    static func report(_ details: String) -> URL? {
        link(subject: String(localized: "Vayad problem report"), body: String(localized: "What happened:") + "\n\n\n" + details)
    }
}

/// Facts about this device that help with a fault. Never an address, a name or anything a person typed.
struct DeviceFacts: Equatable, Sendable {
    var app: String
    var system: String
    var device: String
    var theme: String
    var textSize: String
    var reducesMotion: Bool

    /// The name Apple gives this model, such as "iPhone17,1".
    static var model: String {
        var details = utsname()
        uname(&details)
        return withUnsafeBytes(of: &details.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
    }

    var lines: String {
        [app, system, "Device: \(device)", "Theme: \(theme)", "Text size: \(textSize)", "Reduced motion: \(reducesMotion ? "on" : "off")"].joined(separator: "\n")
    }
}

/// The version people see in the App Store, and the exact build behind it.
struct AppVersion: Equatable, Sendable {
    let version: String
    let build: String

    init(_ information: [String: Any]?) {
        version = information?["CFBundleShortVersionString"] as? String ?? "—"
        build = information?["CFBundleVersion"] as? String ?? "—"
    }

    static var current: AppVersion { AppVersion(Bundle.main.infoDictionary) }
    var words: String { "\(version) (\(build))" }
}

/// Work by others inside this app. The full text of each licence comes with it.
struct OpenLicence: Identifiable, Equatable, Sendable {
    let name: String
    let terms: String
    fileprivate let file: String
    var id: String { file }

    static var all: [OpenLicence] {
        [OpenLicence(name: String(localized: "Country and language data"), terms: "Unicode License", file: "LICENSE-UNICODE"),
         OpenLicence(name: String(localized: "Lucide icons"), terms: "ISC, MIT", file: "LICENSE-LUCIDE"),
         OpenLicence(name: "Nunito", terms: "SIL Open Font License 1.1", file: "LICENSE-NUNITO")]
    }

    var text: String? {
        Bundle.main.url(forResource: file, withExtension: "txt").flatMap { try? String(contentsOf: $0, encoding: .utf8) }
    }
}

/// What the service says about itself (GET /api/v1/settings/status).
struct ServiceReport: Decodable, Equatable, Sendable {
    let capabilities: Capabilities

    var sendsEmail: Bool { capabilities.emailLive || capabilities.invoiceEmail || capabilities.mailboxes }
}

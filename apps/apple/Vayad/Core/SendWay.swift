import Foundation

/// How each app is opened with a reminder in it. The web app has the same rules in features/send/links.ts, and both
/// pass the cases of contracts/messages/cases.json. No link can press send, and Vayad never learns whether the person did.
enum SendWay: Equatable, Sendable {
    typealias App = AutomationRule.Channel
    enum Device: String, Sendable {
        case iphone, computer
        #if os(macOS)
        static let own = Device.computer
        #else
        static let own = Device.iphone
        #endif
    }
    /// What the client page doesn't know yet.
    enum Missing: String, Sendable { case email, phone, messenger, instagram, telegram }

    struct Opening: Equatable, Sendable {
        let link: URL
        /// Exactly what the client would get.
        let text: String
        /// The link can't carry the text for sure: copy it first, and the person pastes it.
        var paste = false
        /// The person picks the chat in the other app.
        var pick = false
    }
    case open(Opening), missing(Missing), phoneOnly
    var opens: Bool { if case .open = self { true } else { false } }
    /// The text is copied first, and the person pastes it.
    var pastes: Bool { if case .open(let opening) = self { opening.paste } else { false } }

    init(_ app: App, to client: ClientCard, text: String, short: String, subject: String, on device: Device = .own) {
        let digits = client.phone.filter(\.isASCIIDigit), message = Self.safe(text)
        func open(_ link: String, _ text: String = text, paste: Bool = false, pick: Bool = false) -> Self {
            guard let link = URL(string: link) else { return .phoneOnly }
            return .open(Opening(link: link, text: text, paste: paste, pick: pick))
        }
        switch app {
        case .email:
            let body = Self.safe(text.replacingOccurrences(of: "\n", with: "\r\n"))
            self = client.email.isEmpty ? .missing(.email)
                : open("mailto:\(ClientCard.address(client.email))?subject=\(Self.safe(subject))&body=\(body)")
        case .whatsapp: self = open("https://wa.me/\(digits)?text=\(message)", pick: digits.isEmpty)
        case .messenger:
            self = client.messenger.isEmpty ? .missing(.messenger) : open("https://m.me/\(Self.safe(client.messenger))", paste: true)
        case .instagram:
            let name = Self.safe(client.instagram)
            self = name.isEmpty ? .missing(.instagram)
                : open(device == .computer ? "https://www.instagram.com/\(name)/" : "https://ig.me/m/\(name)", paste: true)
        case .viber: self = open("viber://forward?text=\(Self.safe(short))", short, pick: true)
        case .telegram:
            if !client.telegram.isEmpty { self = open("https://t.me/\(Self.safe(client.telegram))?text=\(message)") }
            else { self = digits.isEmpty ? .missing(.telegram) : open("https://t.me/+\(digits)?text=\(message)") }
        case .line: self = device == .computer ? .phoneOnly : open("https://line.me/R/share?text=\(message)", pick: true)
        case .sms:
            // Many networks in the Philippines block a personal text that has a link.
            let sent = digits.hasPrefix("63") ? Self.withoutLinks(text) : text
            // Apple documents only the number, so the text is copied as well.
            self = device == .computer ? .phoneOnly : digits.isEmpty ? .missing(.phone)
                : open("sms:+\(digits)&body=\(Self.safe(sent))", sent, paste: true)
        }
    }

    private static func safe(_ text: String) -> String { text.addingPercentEncoding(withAllowedCharacters: .linkText) ?? "" }

    private static func withoutLinks(_ text: String) -> String {
        text.components(separatedBy: "\n").filter { !$0.contains(#/https?:\/\//#.ignoresCase()) }.joined(separator: "\n")
            .replacing(#/\n{3,}/#, with: "\n\n").trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

private extension Character {
    var isASCIIDigit: Bool { ("0"..."9").contains(self) }
}

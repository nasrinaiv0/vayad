import Foundation

/// One way to pay a business, such as a wallet or a bank account, with the text inside its QR code.
/// Vayad prints it on an invoice. It never opens a code, moves money or checks an account.
///
/// The service (payment_methods.py) and the web app (scan.ts) have the same rules.
/// contracts/templates/invoice-cases.json holds the cases that all three must pass.
struct PaymentMethod: Codable, Hashable, Sendable {
    static let most = 3, longestName = 40, longestDetails = 160

    var name: String
    var details = ""
    var code: String?

    /// False for a method that the service would refuse.
    var isValid: Bool {
        let nameFits = !name.isEmpty && name.unicodeScalars.count <= Self.longestName && !name.unicodeScalars.contains(where: \.isControl)
        let detailsFit = details.unicodeScalars.count <= Self.longestDetails
            && !details.unicodeScalars.contains { $0.isControl && !["\t", "\n", "\r"].contains($0) }
        return nameFits && detailsFit && code.map { PayCode.accepted($0) == $0 } != false
    }

    /// The same details as plain text, for pages without QR codes. Links are left out when they don't fit.
    static func text(_ methods: [PaymentMethod]) -> String {
        var blocks = methods.map { method in
            [method.name, method.details.trimmingCharacters(in: .whitespacesAndNewlines)].filter { !$0.isEmpty }.joined(separator: "\n")
        }
        var room = 1000 - blocks.joined(separator: "\n\n").unicodeScalars.count
        for (index, method) in methods.enumerated() {
            guard let link = method.code, link.hasPrefix("https://"), !blocks[index].contains(link), link.count < room else { continue }
            blocks[index] += "\n" + link
            room -= link.count + 1
        }
        return blocks.joined(separator: "\n\n")
    }
}

extension PaymentMethod {
    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        name = try record.decode(String.self, forKey: .name)
        details = try record.decodeIfPresent(String.self, forKey: .details) ?? ""
        code = try record.decodeIfPresent(String.self, forKey: .code)
    }
}

enum PayCode {
    /// The code as Vayad keeps it, or nil for anything that isn't a payment. Accepted: secure links, merchant codes
    /// that follow EMVCo (QR Ph, QRIS, PromptPay, PayNow, DuitNow, Pix and others), UPI and European transfer codes.
    static func accepted(_ text: String) -> String? {
        let code = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let scalars = code.unicodeScalars
        guard (1...500).contains(scalars.count), scalars.allSatisfy({ (" "..."~").contains($0) || $0 == "\r" || $0 == "\n" }) else { return nil }
        if let sum = merchantSum(code) { return checksum(code.dropLast(4)) == sum ? code : nil }
        if code.lowercased().hasPrefix("https://") { return secureLink(code) == code ? code : nil }
        if code.hasPrefix("upi://pay?") {
            let rest = code.dropFirst("upi://pay?".count)
            return !rest.isEmpty && !rest.unicodeScalars.contains(where: \.properties.isWhitespace) ? code : nil
        }
        let lines = code.replacingOccurrences(of: "\r\n", with: "\n")
        return lines.hasPrefix("BCD\n001\n") || lines.hasPrefix("BCD\n002\n") ? code : nil
    }

    /// What a merchant code says about itself, so the owner can check that it is the right one.
    static func read(_ code: String) -> (name: String, amount: String) {
        var found = (name: "", amount: "")
        guard merchantSum(code) != nil else { return found }
        var rest = Substring(code)
        while rest.count >= 4, let size = Int(rest.dropFirst(2).prefix(2)), size >= 0 {
            let value = String(rest.dropFirst(4).prefix(size))
            if rest.hasPrefix("59") { found.name = value }
            if rest.hasPrefix("54") { found.amount = value }
            rest = rest.dropFirst(4 + size)
        }
        return found
    }

    /// A secure public address in one spelling, without the full stop or bracket of the sentence around it.
    static func secureLink(_ text: String) -> String? {
        var link = text[...]
        while let last = link.last, ".,;:!?)]}".contains(last) { link.removeLast() }
        guard link.unicodeScalars.count <= 300, link.unicodeScalars.allSatisfy({ ("!"..."~").contains($0) }),
              link.lowercased().hasPrefix("https://") else { return nil }
        let rest = link.dropFirst(8), host = rest.prefix { !"/?#".contains($0) }
        return host.contains(".") && !host.contains("@") ? "https://" + rest : nil
    }

    /// The checksum written at the end of a merchant code, or nil when it isn't a merchant code.
    private static func merchantSum(_ code: String) -> UInt16? {
        let end = code.suffix(8)
        guard code.count > 14, code.hasPrefix("000201"), end.hasPrefix("6304"),
              end.suffix(4).allSatisfy({ "0123456789ABCDEF".contains($0) }),
              code.unicodeScalars.allSatisfy({ (" "..."~").contains($0) }) else { return nil }
        return UInt16(end.suffix(4), radix: 16)
    }

    /// CRC-16/CCITT-FALSE, which every merchant code uses.
    private static func checksum(_ text: Substring) -> UInt16 {
        text.utf8.reduce(0xFFFF) { sum, byte in
            (0..<8).reduce(sum ^ UInt16(byte) << 8) { value, _ in value & 0x8000 == 0 ? value << 1 : value << 1 ^ 0x1021 }
        }
    }
}

/// The QR code on an invoice without payment methods: the owner's payment link, or their website.
struct ScanTarget: Equatable, Sendable {
    let code: String
    let label: String

    init?(payment: String, website: String) {
        if let pay = Self.firstLink(payment).flatMap(PayCode.secureLink) {
            (code, label) = (pay, "Scan to pay")
        } else if let visit = Self.site(website).flatMap(PayCode.secureLink) {
            (code, label) = (visit, "Scan to visit us")
        } else {
            return nil
        }
    }

    private static func inLink(_ scalar: Unicode.Scalar) -> Bool {
        !scalar.properties.isWhitespace && !"<>\"'`\\".unicodeScalars.contains(scalar)
    }

    private static func firstLink(_ text: String) -> String? {
        var from = text.startIndex
        while let start = text.range(of: "https://", options: [.caseInsensitive, .literal], range: from..<text.endIndex) {
            let rest = text[start.upperBound...].unicodeScalars.prefix(while: inLink)
            if !rest.isEmpty { return "https://" + String(rest) }
            from = start.upperBound
        }
        return nil
    }

    /// "luna.example/shop" with or without "https://" in front.
    private static func site(_ text: String) -> String? {
        var site = text.trimmingCharacters(in: .whitespacesAndNewlines)[...]
        if site.lowercased().hasPrefix("https://") { site = site.dropFirst(8) }
        let labels = site.prefix { $0 != "/" }.split(separator: ".", omittingEmptySubsequences: false)
        guard labels.count > 1, let last = labels.last, (2...24).contains(last.count), last.allSatisfy(\.isPlainLetter),
              labels.dropLast().allSatisfy({ label in
                  (1...63).contains(label.count) && label.first != "-" && label.allSatisfy { $0.isPlainLetter || $0.isPlainDigit || $0 == "-" }
              }), site.unicodeScalars.allSatisfy(inLink) else { return nil }
        return "https://" + site
    }
}

private extension Character {
    var isPlainLetter: Bool { isASCII && isLetter }
    var isPlainDigit: Bool { isASCII && isNumber }
}

private extension Unicode.Scalar {
    var isControl: Bool { value < 0x20 || value == 0x7F }
}

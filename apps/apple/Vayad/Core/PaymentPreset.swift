import Foundation

/// A way to pay that people already know, so nobody has to type "GCash". Any other name can be typed.
struct PaymentPreset: Hashable, Sendable {
    let name: String
    /// What to write in its details.
    let hint: String

    /// What people in this country use most, then what works almost anywhere.
    static func offered(in country: String?) -> [PaymentPreset] { (local[country ?? ""] ?? []) + everywhere }

    static func hint(for name: String) -> String {
        let known = (local.values.joined() + everywhere).first { $0.name.lowercased() == name.trimmed.lowercased() }
        return known?.hint ?? String(localized: "Account name, number or email")
    }

    /// The names are brands, except for the bank transfer. That one is printed on invoices, which are in English.
    private static let local: [String: [PaymentPreset]] = [
        "PH": [.init(name: "GCash", hint: String(localized: "Account name and mobile number")),
               .init(name: "Maya", hint: String(localized: "Account name and mobile number")),
               .init(name: "QR Ph", hint: String(localized: "Account name"))],
        "IN": [.init(name: "UPI", hint: String(localized: "Your UPI ID"))],
        "BR": [.init(name: "Pix", hint: String(localized: "Your Pix key"))],
        "TH": [.init(name: "PromptPay", hint: String(localized: "Account name and phone number"))],
        "SG": [.init(name: "PayNow", hint: String(localized: "Account name and UEN or mobile number"))]
    ]
    private static let everywhere: [PaymentPreset] = [
        .init(name: PaymentMethod.bankTransfer, hint: String(localized: "Bank, account name and account number")),
        .init(name: "PayPal", hint: String(localized: "Your PayPal email or paypal.me name")),
        .init(name: "Wise", hint: String(localized: "Your Wise email or account details"))
    ]
}

extension PaymentMethod {
    static let bankTransfer = "Bank transfer"

    /// The bank details that every plan has, as a payment method. An invoice prints either the methods or the bank
    /// details, so without this somebody who adds GCash would stop printing their bank account and not notice.
    /// Nil when there are none, when they are in a method already, or when there is no room.
    init?(bankOf profile: BusinessProfile) {
        let parts = [profile[.bankName], profile[.accountName], profile[.accountNumber]].map(\.trimmed)
        let details = parts.filter { !$0.isEmpty }.joined(separator: "\n"), account = parts[2].isEmpty ? details : parts[2]
        self.init(name: Self.bankTransfer, details: details)
        let methods = profile.paymentMethods
        guard !details.isEmpty, !methods.contains(where: { $0.details.contains(account) }), methods.count < Self.most, isValid else { return nil }
    }
}

extension PayCode {
    /// What a picture or a person gave, with its link in one spelling. Codes often hold a link in capitals, which
    /// takes fewer squares. The site's name reads the same either way.
    static func written(_ text: String) -> String {
        let code = text.trimmed
        return code.lowercased().hasPrefix("https://") ? "https://" + code.dropFirst(8) : code
    }

    /// The code for a pasted link, with or without "https://", or for the text of a payment code.
    static func link(_ text: String) -> String? {
        let link = written(text)
        if let code = accepted(link) { return code }
        let hasScheme = link.range(of: "^[a-z][a-z0-9+.-]*:", options: [.regularExpression, .caseInsensitive]) != nil
        return hasScheme ? nil : accepted("https://" + link)
    }

    /// Why a code that was read is not one Vayad prints.
    static func whyNot(_ text: String) -> String {
        let code = text.trimmed
        if code.lowercased().hasPrefix("http://") { return String(localized: "This code opens a link that isn't secure. Use one that starts with https://") }
        if code.hasPrefix("000201") { return String(localized: "This payment code is damaged. Save it again from your bank or wallet.") }
        return String(localized: "This isn't a payment code. Use the one your bank or wallet shows for receiving money.")
    }

    /// What a code says about itself, in one line the owner can check, and the amount when it always asks for one.
    static func about(_ code: String) -> (opens: String, amount: String) {
        let known = read(code)
        if !known.name.isEmpty { return (String(localized: "Pays \(known.name)"), known.amount) }
        if code.hasPrefix("https://") {
            let site = code.dropFirst(8)
            return (String(localized: "Opens \(String(site.hasSuffix("/") ? site.dropLast() : site))"), known.amount)
        }
        if code.hasPrefix("upi://") {
            let facts = query(code), payee = [facts["pn"], facts["pa"]].compactMap { $0 }.first { !$0.isEmpty }
            return (payee.map { String(localized: "Pays \($0)") } ?? String(localized: "Pays your UPI ID"), facts["am"] ?? "")
        }
        let transfer = code.hasPrefix("BCD") ? code.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n") : []
        let name = transfer.count > 5 ? transfer[5] : ""
        return (name.isEmpty ? String(localized: "Payment code") : String(localized: "Pays \(name)"), transfer.count > 7 ? transfer[7] : known.amount)
    }

    /// The names and values after the question mark. The first of two equal names counts.
    private static func query(_ code: String) -> [String: String] {
        guard let start = code.firstIndex(of: "?") else { return [:] }
        let pairs = code[code.index(after: start)...].split(separator: "&").map { pair in
            let sides = pair.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
                .map { side in side.replacingOccurrences(of: "+", with: " ") }.map { $0.removingPercentEncoding ?? $0 }
            return (sides[0], sides.count > 1 ? sides[1] : "")
        }
        return Dictionary(pairs) { first, _ in first }
    }
}

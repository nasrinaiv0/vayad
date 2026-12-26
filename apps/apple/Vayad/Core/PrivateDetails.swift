import Foundation

/// Finds what must not go to an AI provider: a password or code, an email address, or a card, bank, tax or phone number.
/// The rules are those of services/api/assistant_cards.py, so the person hears it before anything leaves the device.
/// Amounts and dates are fine.
enum PrivateDetails {
    static let warning = String(localized: "Take out passwords, email addresses, and card, bank, tax or phone numbers. Aries doesn’t need them. Nothing was sent.")

    private static let date = #"\b\d{4}-\d{1,2}-\d{1,2}\b|\b\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\b"#
    private static let card = #"\b\d{4}(?:[ -]?\d{4}){2}[ -]?\d{1,7}\b"#
    private static let anyCase = [
        #"\bpass(?:word|code|phrase)\b\s*(?:is\b|:|=)\s*\S|\b(?:pin|otp|cvv|cvc)\b\D{0,12}\d{3,8}\b"#,
        #"\b(?:(?:account|acct|card|routing|tax|vat|passport)\s*(?:id|no|num|number|#)|acct|tin|ssn|sss|iban|swift|sort code)\b\D{0,16}\d(?:[ -]?\d){4,}"#,
    ]
    private static let exact = [
        #"[^\s@]@[^\s@]+\.[^\s@]"#,
        #"\b[A-Z]{2}\d{2} ?(?:[A-Z0-9]{4} ?){2,7}[A-Z0-9]{1,4}\b"#,
        #"\d{10}|\b\d{2,4}(?:-\d{2,5}){2,}\b|(?:\+|\b0)\d{1,3}(?:[ ().-]{1,2}\d{2,4}){2,}"#,
    ]

    static func found(in text: String) -> Bool {
        let plain = text.replacingOccurrences(of: date, with: " ", options: .regularExpression)
        if anyCase.contains(where: { plain.range(of: $0, options: [.regularExpression, .caseInsensitive]) != nil }) { return true }
        if exact.contains(where: { plain.range(of: $0, options: .regularExpression) != nil }) { return true }
        var rest = plain.startIndex..<plain.endIndex
        while let match = plain.range(of: card, options: .regularExpression, range: rest) {
            if isCard(plain[match]) { return true }
            rest = match.upperBound..<plain.endIndex
        }
        return false
    }

    /// A card number ends in a check digit.
    private static func isCard(_ text: Substring) -> Bool {
        let sum = text.compactMap(\.wholeNumberValue).reversed().enumerated().reduce(0) { total, digit in
            let value = digit.element * (digit.offset % 2 + 1)
            return total + (value > 9 ? value - 9 : value)
        }
        return sum % 10 == 0
    }
}

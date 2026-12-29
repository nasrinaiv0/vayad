/// A single edit stream for typing, Apple's keyboard suggestions and an explicit Paste.
struct VerificationDigits: Equatable, Sendable {
    static let length = 6
    private(set) var digits = ""
    private(set) var verifying = false
    private(set) var invalidPaste = false

    mutating func reset() { self = Self() }

    mutating func edit(_ text: String) -> String? {
        guard !verifying else { return nil }
        guard let clean = Self.normalize(text) else { invalidPaste = true; return nil }
        invalidPaste = false
        digits = clean
        guard digits.count == Self.length else { return nil }
        verifying = true
        return clean
    }

    /// Replaces a partial code. Never truncate or concatenate multiple pasted codes.
    mutating func paste(_ values: [String]) -> String? {
        guard !verifying else { return nil }
        guard values.count == 1, let text = values.first,
              let clean = Self.normalize(text), clean.count == Self.length
        else { invalidPaste = true; return nil }
        return edit(clean)
    }

    private static func normalize(_ text: String) -> String? {
        guard text.utf8.prefix(65).count <= 64 else { return nil }
        var output = ""
        for scalar in text.unicodeScalars {
            switch scalar.properties.generalCategory {
            case .decimalNumber:
                guard output.count < length, let value = scalar.properties.numericValue else { return nil }
                output += String(Int(value))
            default:
                guard scalar.properties.isWhitespace || scalar == "-" || scalar == "\u{2011}" else { return nil }
            }
        }
        return output
    }
}

import Foundation

/// How the policies and the help answers are read, by the same rules as the web app (apps/web/src/components/ui/readingText.ts).
enum ReadingText {
    /// A version starts with its date, so the date a reader sees can't differ from it.
    static func updated(_ version: String, locale: Locale = .current) -> String? {
        guard let date = try? Date(String(version.prefix(10)) + "T00:00:00Z", strategy: .iso8601) else { return nil }
        var style = Date.FormatStyle(locale: locale).day().month(.wide).year()
        style.timeZone = .gmt
        return String(localized: "Updated \(date.formatted(style))")
    }

    struct Paragraph: Hashable {
        /// "Brazil:" in "Brazil: you can ask…", so people find their own line. Empty when there is none.
        let label: String
        let text: String
    }

    static func paragraphs(_ body: String) -> [Paragraph] {
        body.components(separatedBy: "\n\n").map { paragraph in
            let end = paragraph.range(of: "^[^.:?!]{2,60}:(?= )", options: .regularExpression)?.upperBound ?? paragraph.startIndex
            return Paragraph(label: String(paragraph[..<end]), text: String(paragraph[end...]))
        }
    }

    /// Only the two published mailboxes become links.
    static func linked(_ text: String) -> AttributedString {
        var whole = AttributedString(), rest = text[...]
        while let found = rest.range(of: #"(support|dpo)@nasrinai\.com"#, options: .regularExpression) {
            var address = AttributedString(rest[found])
            address.link = URL(string: "mailto:" + rest[found])
            whole += AttributedString(rest[..<found.lowerBound]) + address
            rest = rest[found.upperBound...]
        }
        return whole + AttributedString(rest)
    }
}

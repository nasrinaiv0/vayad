import SwiftUI

/// Policy and help text. It is never treated as markup.
struct ReadingBody: View {
    let text: String

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            ForEach(Array(ReadingText.paragraphs(text).enumerated()), id: \.offset) { _, paragraph in
                Text(Self.styled(paragraph))
                    .vayadFont(.callout).foregroundStyle(Look.inkSoft).lineSpacing(4)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .tint(Look.link)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The label is bold, and a link has more than its color.
    private static func styled(_ paragraph: ReadingText.Paragraph) -> AttributedString {
        let text = ReadingText.linked(paragraph.text)
        var whole = AttributedString(paragraph.label)
        whole.inlinePresentationIntent = .stronglyEmphasized
        for run in text.runs {
            var piece = AttributedString(text[run.range])
            if run.link != nil { piece.underlineStyle = .single }
            whole += piece
        }
        return whole
    }
}

/// Whose document this is, its name and when it changed.
struct ReadingTitle: View {
    let title: String
    let version: String?
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        HStack(spacing: Look.gap) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Vayad by NasrinAI").vayadFont(.footnote).foregroundStyle(Look.muted)
                Text(verbatim: title).vayadFont(.title2, .bold).foregroundStyle(Look.ink).accessibilityAddTraits(.isHeader)
                if let updated = version.flatMap({ ReadingText.updated($0) }) {
                    Text(verbatim: updated).vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if !size.isAccessibilitySize { VayadMark().frame(width: 40, height: 40).accessibilityHidden(true) }
        }
        .card()
    }
}

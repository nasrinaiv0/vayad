import CoreText
import SwiftUI

/// Writes and draws on a page in hundredths of its width, so a page looks the same as a thumbnail and full size.
/// The PDF from the service uses the same sizes.
struct PaperPen {
    struct Style {
        var size: CGFloat
        var face = PaperFace.text
        var colour: Color
        /// The room between letters, in letter heights.
        var tracking: CGFloat = 0
        var capitals = false
    }

    enum Side { case leading, centre, trailing }

    var context: GraphicsContext
    /// One hundredth of the page's width, in points.
    let unit: CGFloat

    /// Writes from the top corner on `side`, on as many lines as it needs. Returns the height.
    @discardableResult
    func write(_ words: String, _ style: Style, x: CGFloat, y: CGFloat, width: CGFloat = 100, side: Side = .leading) -> CGFloat {
        let text = resolved(words, style), room = CGSize(width: width * unit, height: .greatestFiniteMagnitude)
        let size = text.measure(in: room)
        switch side {
        // A little more room than measured, or rounding could break the last word off.
        case .leading: context.draw(text, in: CGRect(x: x * unit, y: y * unit, width: size.width + 1, height: size.height + 1))
        case .centre: context.draw(text, at: CGPoint(x: x * unit, y: y * unit), anchor: .top)
        case .trailing: context.draw(text, at: CGPoint(x: x * unit, y: y * unit), anchor: .topTrailing)
        }
        return size.height / unit
    }

    func height(_ words: String, _ style: Style, width: CGFloat = 100) -> CGFloat { measure(words, style, width: width).height }

    func measure(_ words: String, _ style: Style, width: CGFloat = 1000) -> CGSize {
        let size = resolved(words, style).measure(in: CGSize(width: width * unit, height: .greatestFiniteMagnitude))
        return CGSize(width: size.width / unit, height: size.height / unit)
    }

    /// The same style, or smaller when the words are too long for one line of their place.
    func fitted(_ words: String, _ style: Style, room: CGFloat) -> Style {
        let width = measure(words, style).width
        guard width > room else { return style }
        var smaller = style
        smaller.size *= room / width * 0.99
        return smaller
    }

    func fill(_ colour: Color, x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, corner: CGFloat = 0) {
        context.fill(Path(roundedRect: rect(x, y, width, height), cornerRadius: corner * unit), with: .color(colour))
    }

    func frame(_ colour: Color, x: CGFloat, y: CGFloat, width: CGFloat, height: CGFloat, line: CGFloat, dash: [CGFloat] = []) {
        context.stroke(Path(rect(x, y, width, height)), with: .color(colour), style: StrokeStyle(lineWidth: line * unit, dash: dash.map { $0 * unit }))
    }

    func rect(_ x: CGFloat, _ y: CGFloat, _ width: CGFloat, _ height: CGFloat) -> CGRect {
        CGRect(x: x * unit, y: y * unit, width: width * unit, height: height * unit)
    }

    private func resolved(_ words: String, _ style: Style) -> GraphicsContext.ResolvedText {
        let points = style.size * unit
        return context.resolve(Text(verbatim: style.capitals ? words.uppercased() : words)
            .font(style.face.font(points)).tracking(style.tracking * points).foregroundStyle(style.colour))
    }
}

/// The typefaces on an invoice. The headings use the files that the PDF uses.
enum PaperFace: Equatable {
    case text, bold, capitals, display

    init(_ choice: TemplateSpec.Typography.Display) {
        switch choice {
        case .cinzel: self = .capitals
        case .playfair: self = .display
        case .nunito: self = .bold
        }
    }

    func font(_ points: CGFloat) -> Font {
        switch self {
        case .text: .custom(LookWeight.regular.file, fixedSize: points)
        case .bold: .custom(LookWeight.bold.file, fixedSize: points)
        case .capitals: Self.capitalsFile.map { .custom($0, fixedSize: points) } ?? .system(size: points, weight: .semibold, design: .serif)
        case .display: Self.displayFile.map { .custom($0, fixedSize: points) } ?? .system(size: points, weight: .bold, design: .serif)
        }
    }

    private static let capitalsFile = installed("VayadCapitals-SemiBold")
    private static let displayFile = installed("VayadDisplay-Bold")

    /// Makes a font file of the app ready for use. Nil when it isn't there, and then Apple's own serif takes its place.
    private static func installed(_ name: String) -> String? {
        if let file = Bundle.main.url(forResource: name, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(file as CFURL, .process, nil) }
        return CTFontCopyPostScriptName(CTFontCreateWithName(name as CFString, 12, nil)) as String == name ? name : nil
    }
}

extension Color {
    /// A colour written as "#0F3D2E".
    init(hex: String) {
        let parts = HexColour.channels(hex)
        self.init(.sRGB, red: parts[0] / 255, green: parts[1] / 255, blue: parts[2] / 255)
    }
}

extension Path {
    /// `place` moves and stretches the path to where it goes.
    init(_ steps: [PathStep], _ place: CGAffineTransform) {
        self.init()
        for step in steps {
            switch step {
            case .move(let to): move(to: to.applying(place))
            case .line(let to): addLine(to: to.applying(place))
            case .curve(let one, let two, let to): addCurve(to: to.applying(place), control1: one.applying(place), control2: two.applying(place))
            case .close: closeSubpath()
            }
        }
    }
}

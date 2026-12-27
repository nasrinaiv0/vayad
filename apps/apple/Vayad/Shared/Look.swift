import SwiftUI

/// Sizes that every screen shares. Space between things goes up in steps of 4 and 8.
extension Look {
    static let cardRadius: CGFloat = 22
    static let cardPadding: CGFloat = 16
    /// A part inside a card follows the card's corner: the outer radius minus the padding, and never less than 8.
    static let innerRadius: CGFloat = 12
    /// The smallest height of anything that answers a tap.
    static let control: CGFloat = 44
    static let gap: CGFloat = 12

    static var card: RoundedRectangle { RoundedRectangle(cornerRadius: cardRadius, style: .continuous) }
}

// MARK: Nunito

/// The weights of Nunito in the app. tools/make_ios_fonts.py makes one file for each.
enum LookWeight: String, CaseIterable {
    case regular = "Regular", medium = "Medium", semibold = "SemiBold", bold = "Bold"

    var file: String { "Nunito-" + rawValue }

    /// One step up, for people who turned on Bold Text.
    var heavier: LookWeight {
        switch self {
        case .regular: .semibold
        case .medium, .semibold, .bold: .bold
        }
    }
}

extension Font {
    /// Nunito in one of Apple's text sizes. It grows with Dynamic Type, and its digits all have the same width.
    /// On a view, prefer `.vayadFont(…)`: it also follows Bold Text.
    static func vayad(_ style: TextStyle = .body, _ weight: LookWeight? = nil) -> Font {
        .custom((weight ?? style.weight).file, size: style.points, relativeTo: style)
    }
}

extension View {
    /// Nunito for this text: titles are tight and heavier, everything else is quiet.
    func vayadFont(_ style: Font.TextStyle, _ weight: LookWeight? = nil) -> some View {
        modifier(VayadFont(style: style, weight: weight ?? style.weight))
    }
}

private struct VayadFont: ViewModifier {
    let style: Font.TextStyle
    let weight: LookWeight
    @Environment(\.legibilityWeight) private var legibility

    func body(content: Content) -> some View {
        content
            .font(.vayad(style, legibility == .bold ? weight.heavier : weight))
            .fontDesign(nil)
            .tracking(style.tracking)
    }
}

extension Font.TextStyle {
    /// Apple's own size for this style at the standard text size.
    var points: CGFloat {
        #if os(macOS)
        switch self {
        case .largeTitle: 26
        case .title: 22
        case .title2: 17
        case .title3: 15
        case .callout: 12
        case .subheadline: 11
        case .footnote, .caption, .caption2: 10
        default: 13
        }
        #else
        switch self {
        case .largeTitle: 34
        case .title: 28
        case .title2: 22
        case .title3: 20
        case .callout: 16
        case .subheadline: 15
        case .footnote: 13
        case .caption: 12
        case .caption2: 11
        default: 17
        }
        #endif
    }

    fileprivate var weight: LookWeight {
        switch self {
        case .largeTitle, .title: .bold
        case .title2, .title3, .headline: .semibold
        default: .regular
        }
    }

    fileprivate var tracking: CGFloat {
        switch self {
        case .largeTitle, .title: points * -0.028
        case .title2, .title3: points * -0.02
        default: 0
        }
    }
}

// MARK: Glass

extension View {
    /// Apple's glass, for bars and menus that float over a page. Cards on a page stay flat.
    /// Older systems get frosted material, and Reduce Transparency gets a solid surface.
    func vayadGlass(in shape: some InsettableShape = Capsule(), interactive: Bool = false) -> some View {
        modifier(VayadGlass(shape: shape, interactive: interactive))
    }

    /// The same glass behind words or an amount. The surface in front of it keeps the page that passes below from mixing with them.
    func vayadReadingGlass(in shape: some InsettableShape = Capsule()) -> some View {
        background(Look.surface.opacity(0.86), in: shape).vayadGlass(in: shape)
    }
}

private struct VayadGlass<Outline: InsettableShape>: ViewModifier {
    let shape: Outline
    let interactive: Bool
    @Environment(\.accessibilityReduceTransparency) private var solid
    @Environment(\.colorSchemeContrast) private var contrast

    func body(content: Content) -> some View {
        if solid {
            content.background(Look.surface, in: shape).overlay(edge)
        } else if #available(iOS 26.0, macOS 26.0, *) {
            content.glassEffect(interactive ? .regular.interactive() : .regular, in: shape)
        } else {
            content.background(.regularMaterial, in: shape).overlay(edge)
        }
    }

    private var edge: some View {
        shape.strokeBorder(contrast == .increased ? Look.muted : Look.hairlineStrong, lineWidth: contrast == .increased ? 1 : 0.5)
            .allowsHitTesting(false)
    }
}

// MARK: The whole app

extension View {
    /// Vayad's text and tint for everything inside. Set once, around the app and around a picture in a test.
    func vayadLook() -> some View {
        // Screens that still ask for the system font get its rounded design, which is the closest to Nunito.
        font(.vayad()).fontDesign(.rounded).tint(Look.tint)
    }
}

/// The theme the person chose, for each window.
struct ChosenTheme: ViewModifier {
    @AppStorage("vayad.theme") private var theme = "system"

    func body(content: Content) -> some View {
        content.preferredColorScheme(theme == "dark" ? .dark : theme == "light" ? .light : nil)
    }
}

extension Look {
    /// Page titles belong to the system's navigation bar on iPhone and iPad, which takes its font here.
    @MainActor static func dressBars() {
        #if os(iOS)
        func font(_ style: UIFont.TextStyle, _ size: Font.TextStyle, _ weight: LookWeight) -> UIFont {
            let base = UIFont(name: weight.file, size: size.points) ?? .systemFont(ofSize: size.points, weight: .bold)
            return UIFontMetrics(forTextStyle: style).scaledFont(for: base)
        }
        let bar = UINavigationBar.appearance()
        bar.titleTextAttributes = [.font: font(.headline, .headline, .semibold)]
        bar.largeTitleTextAttributes = [.font: font(.largeTitle, .largeTitle, .bold)]
        #endif
    }
}

#if DEBUG
#Preview("Text") {
    ScrollView {
        VStack(alignment: .leading, spacing: 12) {
            Text("Invoices").vayadFont(.largeTitle)
            Text("Overdue and due soon").vayadFont(.title2)
            Text("River Lane Studio").vayadFont(.headline)
            Text("₱62,400.00 is due on 14 January.").vayadFont(.body)
            Text("Saved a moment ago").vayadFont(.footnote).foregroundStyle(Look.muted)
            Label("Glass is for bars and menus", icon: .layers).padding(14).vayadReadingGlass()
        }
        .padding().frame(maxWidth: .infinity, alignment: .leading)
    }
    .background(Look.canvas)
    .vayadLook()
}
#endif

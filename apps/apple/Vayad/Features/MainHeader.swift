import SwiftUI

/// What a person can open from the bar of a main page.
enum HeaderPlace { case account, search, notifications, settings }

/// The bar of a main page, as in the web and Android app: the fox with a greeting on one side, and search, the bell and
/// the gear in one capsule on the other. The title of the page appears between them once it has scrolled away.
@MainActor struct MainHeader: ToolbarContent {
    @Environment(\.usesVerticalBar) private var vertical
    let welcome: Welcome
    /// What the bell found, such as "2 overdue".
    let today: String
    let news: Int
    let face: AccountFace
    let isPremium: Bool
    /// Only the fox stays while the title of the page needs the room.
    let isSmall: Bool
    /// How wide the greeting may be.
    let room: CGFloat
    let open: (HeaderPlace) -> Void

    var body: some ToolbarContent {
        if vertical {
            // Custom toolbar views can disappear when the system moves the bar to the side.
            ToolbarItem(placement: .navigation) {
                Button("Your account", systemImage: "person.crop.circle") { open(.account) }
                    .accessibilityValue(Text(verbatim: spoken))
            }
            ToolbarItemGroup(placement: .primaryAction) {
                Button("Search", systemImage: "magnifyingglass") { open(.search) }.keyboardShortcut("k", modifiers: .command)
                Button("Notifications", systemImage: "bell") { open(.notifications) }.badge(news)
                Button("Settings", systemImage: "gearshape") { open(.settings) }.keyboardShortcut(",", modifiers: .command)
            }
        } else if #available(iOS 26.0, macOS 26.0, *) {
            // The fox stands on the page itself. Only the tools are glass.
            ToolbarItem(placement: .navigation) { person }.sharedBackgroundVisibility(.hidden)
            ToolbarItemGroup(placement: .primaryAction) { tools }
        } else {
            ToolbarItem(placement: .navigation) { person }
            ToolbarItem(placement: .primaryAction) {
                HStack(spacing: 0) { tools }.padding(.horizontal, 4).vayadGlass(interactive: true)
            }
        }
    }

    private var person: some View {
        Button { open(.account) } label: {
            HStack(spacing: 7) {
                face
                if !isSmall { WelcomeWords(welcome: welcome, today: today, isPremium: isPremium, room: room).transition(.opacity) }
            }
            .animation(.easeOut(duration: 0.18), value: isSmall)
            .contentShape(Rectangle())
        }
        .buttonStyle(FoxDucks())
        .dynamicTypeSize(...DynamicTypeSize.xxLarge)
        .accessibilityLabel("Your account")
        .accessibilityValue(Text(verbatim: spoken))
        .accessibilityShowsLargeContentViewer { Label("Your account", icon: .person) }
    }

    private var spoken: String {
        [welcome.name, welcome.line(today: today)].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    @ViewBuilder private var tools: some View {
        HeaderTool("Search", icon: .search) { open(.search) }.keyboardShortcut("k", modifiers: .command)
        NoticesButton(news: news) { open(.notifications) }
        #if os(iOS)
        // A Mac has its settings in the app's own menu.
        HeaderTool("Settings", icon: .settings) { open(.settings) }.keyboardShortcut(",", modifiers: .command)
        #endif
    }
}

/// One of the three tools. The bar decides how large its icon is, and the name is read out.
struct HeaderTool: View {
    private let name: LocalizedStringKey
    private let icon: VayadIcon.Name
    private let action: () -> Void

    init(_ name: LocalizedStringKey, icon: VayadIcon.Name, action: @escaping () -> Void) {
        self.name = name
        self.icon = icon
        self.action = action
    }

    var body: some View {
        let button = Button(action: action) { Label(name, systemSized: icon) }.labelStyle(.iconOnly).tint(Look.ink)
        if #available(iOS 26.0, macOS 26.0, *) {
            button
        } else {
            button.frame(minWidth: Look.control, minHeight: 40).contentShape(Rectangle())
        }
    }
}

/// The greeting, and later what matters today, above the person's name. Without a name the greeting stands alone, above
/// what the account is. The narrowest phones have room for the name alone.
private struct WelcomeWords: View {
    let welcome: Welcome
    let today: String
    let isPremium: Bool
    let room: CGFloat

    var body: some View {
        let isNarrow = room < Welcome.roomToGreet
        VStack(alignment: .leading, spacing: 0) {
            if welcome.name.isEmpty {
                if !isNarrow { stranger }
            } else {
                if !isNarrow { line }
                Text(verbatim: welcome.name).vayadFont(.title3, .bold)
            }
        }
        .foregroundStyle(Look.ink)
        .lineLimit(1).minimumScaleFactor(0.8)
        // A definite width: since iOS 26 the bar gives a button with its own style no more room than its icon, and the
        // words beside the fox were cut away.
        .frame(width: room, alignment: .leading)
        .animation(.easeOut(duration: 0.42), value: welcome.line(today: today))
    }

    @ViewBuilder private var stranger: some View {
        Text(verbatim: welcome.greeting.words).vayadFont(.headline, .bold)
        Text(isPremium ? "Personal workspace" : "Free · This device").vayadFont(.caption, .medium).foregroundStyle(Look.muted)
    }

    private var line: some View {
        let words = welcome.line(today: today)
        return Text(verbatim: words).vayadFont(.footnote, .medium).foregroundStyle(Look.muted)
            .id(words)
            .transition(.asymmetric(insertion: .opacity.combined(with: .offset(y: 7)), removal: .identity))
    }
}

/// The fox goes down a little under the finger, as on the web.
private struct FoxDucks: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .environment(\.foxIsDown, configuration.isPressed)
            .animation(.spring(duration: 0.28, bounce: 0.3), value: configuration.isPressed)
    }
}

private struct FoxIsDown: EnvironmentKey { static let defaultValue = false }

private extension EnvironmentValues {
    var foxIsDown: Bool {
        get { self[FoxIsDown.self] }
        set { self[FoxIsDown.self] = newValue }
    }
}

// MARK: The face

/// Vayad's fox looks out of the sun, or out from under the moon, unless the business has its own logo. It has the
/// proportions of the web app's drawing (apps/web/src/shell/Greeter.tsx), which is 56 units wide with its rays.
struct AccountFace: View {
    let welcome: Welcome
    /// The address of the business's logo, and empty without one.
    var logo = ""
    /// The green dot of an account that keeps its work online.
    var isSynced = false
    @Environment(\.foxIsDown) private var isDown
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isUp = false

    private static let side: CGFloat = 44
    private static let unit: CGFloat = 44 / 56

    var body: some View {
        ZStack {
            if let mark = logo.isEmpty ? nil : LogoMark.of(logo) { own(mark) } else { fox }
        }
        .frame(width: Self.side, height: Self.side)
        .overlay(alignment: .bottomTrailing) { if isSynced { dot } }
        .accessibilityHidden(true)
        .onAppear(perform: rise)
    }

    private func own(_ mark: LogoMark) -> some View {
        Image(decorative: mark.logo, scale: 1).resizable().scaledToFit()
            .padding(5).frame(width: 40, height: 40)
            .background(mark.isLight ? Color.black : Color.white, in: Circle())
            .clipShape(Circle())
            .overlay(Circle().strokeBorder(Look.hairline, lineWidth: 1))
    }

    private var fox: some View {
        let unit = Self.unit, side = 48 * unit
        return ZStack {
            FoxSky(isNight: welcome.isNight, unit: unit, isUp: isUp)
            Image(decorative: "VayadFoxFace").resizable().scaledToFit()
                .frame(width: side, height: side)
                .offset(y: unit + (isUp ? (isDown ? 9 * unit : 0) : 44 * unit))
                .frame(width: Self.side, height: Self.side)
                .clipShape(FoxWindow(unit: unit))
        }
    }

    private var dot: some View {
        Circle().fill(Look.paid).frame(width: 9, height: 9)
            .padding(2).background(Look.canvas, in: Circle())
            .offset(x: -1, y: -1)
    }

    /// The fox comes up the first time only. Every page has its own bar, and it doesn't perform on each of them.
    private func rise() {
        guard !isUp else { return }
        guard !welcome.hasRisen, !reduceMotion else {
            isUp = true
            return
        }
        welcome.hasRisen = true
        withAnimation(.spring(duration: 0.76, bounce: 0.34).delay(0.2)) { isUp = true }
    }
}

/// The sun of the day or the moon of the evening, flat and in the app's own yellow.
private struct FoxSky: View {
    let isNight: Bool
    let unit: CGFloat
    let isUp: Bool

    var body: some View {
        ZStack {
            if !isNight { rays.rotationEffect(.degrees(isUp ? 0 : -70)).opacity(isUp ? 1 : 0) }
            Circle().fill(isNight ? Color(white: 0.15) : Look.accent).frame(width: 42 * unit, height: 42 * unit)
            if isNight { FoxMoon(unit: unit).fill(Look.accent).opacity(isUp ? 1 : 0) }
        }
    }

    /// The web mixes a quarter of the link colour into the yellow, so the rays show on a light page.
    private var rays: some View {
        let style = StrokeStyle(lineWidth: 2.4 * unit, lineCap: .round)
        return ZStack {
            SunRays(unit: unit).stroke(Look.accent, style: style)
            SunRays(unit: unit).stroke(Look.link.opacity(0.24), style: style)
        }
    }
}

private struct SunRays: Shape {
    let unit: CGFloat

    func path(in rect: CGRect) -> Path {
        var path = Path()
        for turn in stride(from: 0.0, to: 360.0, by: 30.0) {
            let angle = turn * Double.pi / 180
            let across = CGFloat(cos(angle)) * unit, down = CGFloat(sin(angle)) * unit
            path.move(to: CGPoint(x: rect.midX + 24.6 * across, y: rect.midY + 24.6 * down))
            path.addLine(to: CGPoint(x: rect.midX + 26.4 * across, y: rect.midY + 26.4 * down))
        }
        return path
    }
}

/// A crescent above the fox's ear.
private struct FoxMoon: Shape {
    let unit: CGFloat

    func path(in rect: CGRect) -> Path {
        func spot(_ x: CGFloat, _ y: CGFloat) -> CGPoint { CGPoint(x: rect.midX + x * unit, y: rect.midY + y * unit) }
        var path = Path()
        path.move(to: spot(1.6, -19.6))
        path.addArc(center: spot(0.06, -14.22), radius: 5.6 * unit, startAngle: .degrees(-74), endAngle: .degrees(30.2), clockwise: true)
        path.addArc(center: spot(7.8, -17.33), radius: 6.6 * unit, startAngle: .degrees(116), endAngle: .degrees(200.1), clockwise: false)
        path.closeSubpath()
        return path
    }
}

/// Open above and round below: the fox stands inside the disc, and its ears come out of it.
private struct FoxWindow: Shape {
    let unit: CGFloat

    func path(in rect: CGRect) -> Path {
        let radius = 21 * unit
        var path = Path()
        path.move(to: CGPoint(x: rect.minX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.minX, y: rect.minY - 6 * unit))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY - 6 * unit))
        path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        path.addLine(to: CGPoint(x: rect.midX + radius, y: rect.midY))
        path.addArc(center: CGPoint(x: rect.midX, y: rect.midY), radius: radius, startAngle: .degrees(0), endAngle: .degrees(180), clockwise: false)
        path.closeSubpath()
        return path
    }
}

// MARK: The title takes the greeting's place

extension View {
    /// Says when a page has moved up so far that its own title is gone. Before iOS 18 nothing says that, so the greeting
    /// is kept short there instead.
    func watchesScroll(after distance: CGFloat, _ passed: @escaping (Bool) -> Void) -> some View {
        modifier(ScrollWatch(distance: distance, passed: passed))
    }
}

private struct ScrollWatch: ViewModifier {
    let distance: CGFloat
    let passed: (Bool) -> Void

    func body(content: Content) -> some View {
        if #available(iOS 18.0, macOS 15.0, *) {
            content.onScrollGeometryChange(for: Bool.self) { [distance] page in
                page.contentOffset.y + page.contentInsets.top > distance
            } action: { _, isPast in passed(isPast) }
        } else {
            content
        }
    }
}

import SwiftUI

// MARK: Cards and headings

extension View {
    /// A card on the page. Keep one main button in it.
    func card(padding: CGFloat = Look.cardPadding) -> some View {
        self.padding(padding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Look.surface, in: Look.card)
    }
}

extension View {
    /// Keeps a list or a form as wide as it reads well, in the middle of an iPad. A phone keeps Apple's own edges.
    func readingWidth(_ width: CGFloat = 640) -> some View { modifier(ReadingWidth(most: width)) }
}

private struct ReadingWidth: ViewModifier {
    let most: CGFloat
    @State private var room: CGFloat = 0

    func body(content: Content) -> some View {
        let side = (room - most) / 2
        content
            .contentMargins(.horizontal, side > 16 ? side : nil, for: .scrollContent)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { room = $0 }
    }
}

/// What a page is called and, when it helps, one line about it. Pages with a navigation title use that instead.
struct PageHeader<Action: View>: View {
    let title: LocalizedStringKey
    var subtitle: LocalizedStringKey?
    @ViewBuilder let action: () -> Action

    init(_ title: LocalizedStringKey, subtitle: LocalizedStringKey? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() }) {
        self.title = title
        self.subtitle = subtitle
        self.action = action
    }

    var body: some View {
        Beside(alignment: .lastTextBaseline) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title).vayadFont(.largeTitle).accessibilityAddTraits(.isHeader)
                if let subtitle { Text(subtitle).vayadFont(.subheadline).foregroundStyle(Look.muted) }
            }
        } trailing: { action() }
    }
}

/// The name of a group of cards or rows.
struct SectionHeading<Action: View>: View {
    let title: LocalizedStringKey
    var subtitle: LocalizedStringKey?
    @ViewBuilder let action: () -> Action

    init(_ title: LocalizedStringKey, subtitle: LocalizedStringKey? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() }) {
        self.title = title
        self.subtitle = subtitle
        self.action = action
    }

    var body: some View {
        Beside(alignment: .firstTextBaseline) {
            VStack(alignment: .leading, spacing: 2) {
                Text(title).vayadFont(.title3).accessibilityAddTraits(.isHeader)
                if let subtitle { Text(subtitle).vayadFont(.footnote).foregroundStyle(Look.muted) }
            }
        } trailing: { action() }
    }
}

/// Two things side by side. The second one moves below when the text is very large.
struct Beside<Leading: View, Trailing: View>: View {
    var alignment: VerticalAlignment = .center
    @ViewBuilder let leading: () -> Leading
    @ViewBuilder let trailing: () -> Trailing
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(alignment: alignment, spacing: Look.gap))
        layout {
            leading().frame(maxWidth: .infinity, alignment: .leading)
            trailing()
        }
    }
}

// MARK: Figures

struct KPIGrid<Content: View>: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @ViewBuilder let content: () -> Content

    var body: some View {
        let column = GridItem(typeSize.isAccessibilitySize ? .flexible() : .adaptive(minimum: 150), spacing: Look.gap)
        LazyVGrid(columns: [column], spacing: Look.gap, content: content)
    }
}

/// One figure with its name, such as what is overdue. `value` is already written the way the person reads money.
struct KPICard: View {
    let title: LocalizedStringKey
    let value: String
    let icon: VayadIcon.Name
    var tone: Tone = .neutral

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            IconTile(icon, tone: tone)
            VStack(alignment: .leading, spacing: 2) {
                Text(title).vayadFont(.footnote).foregroundStyle(Look.muted)
                Text(value).vayadFont(.title3).foregroundStyle(tone == .late ? Look.late : Look.ink)
                    .lineLimit(1).minimumScaleFactor(0.6)
            }
        }
        .card()
        .accessibilityElement(children: .combine)
    }
}

#if DEBUG
#Preview("Cards and rows") {
    ScrollView {
        VStack(alignment: .leading, spacing: 20) {
            PageHeader("Clients", subtitle: "Who you work with and what they owe.")
            KPIGrid {
                KPICard(title: "Overdue", value: "₱18,500.00", icon: .calendar, tone: .late)
                KPICard(title: "Due soon", value: "₱62,400.00", icon: .clock)
            }
            VStack(alignment: .leading, spacing: 4) {
                SectionHeading("Recent") { Button("See all") {}.buttonStyle(.vayadQuiet) }
                VayadRow(verbatim: "River Lane Studio", detail: "Due 14 January", icon: .person, opens: true) { Text(verbatim: "₱1,200.00") }
                Divider()
                VayadRow(verbatim: "Harbor Café", detail: "INV-0042", icon: .invoice, tone: .late) { StatusChip("Late", tone: .late) }
                Divider()
                VayadRow(verbatim: "Northwind Print", detail: "INV-0041", icon: .check, tone: .paid) { StatusChip("Paid", tone: .paid) }
            }
            .card()
        }
        .padding()
    }
    .background(Look.canvas)
    .vayadLook()
}
#endif

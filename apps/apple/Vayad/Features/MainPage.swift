import SwiftUI

/// Home, Automation and Clients: cards on the page's colour under one large title. The title scrolls away with the
/// page, and a small one fades into the bar.
struct MainPage<Action: View, Content: View>: View {
    private let title: LocalizedStringKey
    private let subtitle: LocalizedStringKey?
    private let action: () -> Action
    private let content: () -> Content
    @State private var scrolled = false

    init(_ title: LocalizedStringKey, subtitle: LocalizedStringKey? = nil, @ViewBuilder action: @escaping () -> Action = { EmptyView() },
         @ViewBuilder content: @escaping () -> Content) {
        self.title = title
        self.subtitle = subtitle
        self.action = action
        self.content = content
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Look.gap) {
                PageHeader(title, subtitle: subtitle, action: action)
                    .onGeometryChange(for: Bool.self) { $0.frame(in: .scrollView).maxY < 12 } action: { scrolled = $0 }
                content()
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
            .frame(maxWidth: 1100).frame(maxWidth: .infinity)
        }
        .background { WeatherBackground() }
        .navigationTitle(title)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
        .titleInBar(Text(title), shown: scrolled)
    }
}

extension View {
    /// The small title in the bar. It appears when the large one on the page has scrolled away.
    func titleInBar(_ title: Text, shown: Bool) -> some View {
        #if os(iOS)
        toolbar {
            ToolbarItem(placement: .principal) {
                title.vayadFont(.headline).lineLimit(1).opacity(shown ? 1 : 0)
                    .animation(.easeOut(duration: 0.18), value: shown)
                    .accessibilityHidden(true)
            }
        }
        #else
        self
        #endif
    }
}

/// The cards of a page that opens from one of the main pages.
struct CardPage<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: Look.gap) { content() }
                .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 24)
                .frame(maxWidth: 640).frame(maxWidth: .infinity)
        }
        .background(Look.canvas)
    }
}

/// Two groups of cards: one above the other on a phone, side by side where both have room.
struct CardColumns<First: View, Second: View>: View {
    @ViewBuilder let first: () -> First
    @ViewBuilder let second: () -> Second
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        if typeSize.isAccessibilitySize { stack } else {
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 16) {
                    VStack(spacing: 16) { first() }.frame(maxWidth: .infinity)
                    VStack(spacing: 16) { second() }.frame(maxWidth: .infinity)
                }
                .frame(minWidth: 740, idealWidth: 740, maxWidth: .infinity)
                stack
            }
        }
    }

    private var stack: some View {
        VStack(spacing: Look.gap) {
            first()
            second()
        }
    }
}

/// Rows of one card with a line between them.
struct CardRows<Row: Identifiable, Content: View>: View {
    let rows: [Row]
    @ViewBuilder let content: (Row) -> Content

    var body: some View {
        VStack(spacing: 0) {
            ForEach(rows) { row in
                content(row).padding(.vertical, 6)
                if row.id != rows.last?.id { Divider().overlay(Look.hairline) }
            }
        }
    }
}

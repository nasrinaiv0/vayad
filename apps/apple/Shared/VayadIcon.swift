import SwiftUI

/// An icon of the web and Android app, drawn from the same artwork. It takes the text colour around it and grows with
/// the reader's text size. The words beside it, or its button's label, say what it means.
///
///     VayadIcon(.invoice)
///     VayadIcon(.home, size: 28)
struct VayadIcon: View {
    private let name: Name
    @ScaledMetric private var size: CGFloat

    init(_ name: Name, size: CGFloat = 24, relativeTo style: Font.TextStyle = .body) {
        self.name = name
        _size = ScaledMetric(wrappedValue: size, relativeTo: style)
    }

    var body: some View {
        Image(decorative: name.asset)
            .resizable().scaledToFit()
            .frame(width: size, height: size)
            .flipsForRightToLeftLayoutDirection(name.turns)
    }
}

extension VayadIcon.Name {
    var asset: String { "Icons/" + rawValue }
}

extension Label where Title == Text, Icon == VayadIcon {
    /// Words with an icon in front, on a page or in a button.
    init(_ title: LocalizedStringKey, icon: VayadIcon.Name, size: CGFloat = 20) {
        self.init { Text(title) } icon: { VayadIcon(icon, size: size) }
    }
}

extension Label where Title == Text, Icon == Image {
    /// For tabs, menus and the navigation bar, where the system decides how large the picture is.
    init(_ title: LocalizedStringKey, systemSized icon: VayadIcon.Name) {
        self.init(title, image: icon.asset)
    }
}

#if DEBUG
#Preview("Icons") {
    ScrollView {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 84))], spacing: 16) {
            ForEach(VayadIcon.Name.allCases, id: \.self) { name in
                VStack(spacing: 6) {
                    VayadIcon(name, size: 28)
                    Text(name.rawValue).font(.caption2)
                }
            }
        }
        .padding()
    }
}
#endif

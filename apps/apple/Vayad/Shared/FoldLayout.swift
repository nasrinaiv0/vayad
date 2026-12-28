import SwiftUI

extension EnvironmentValues {
    var usesVerticalBar: Bool {
        #if os(iOS)
        if #available(iOS 27.1, *) { return toolbarVerticalEdge != nil }
        #endif
        return false
    }
}

extension View {
    /// Apply outside the scroll view, so its viewport resizes without replacing the form or its focus.
    func clearOfFold() -> some View { modifier(ClearOfFold()) }
}

private struct ClearOfFold: ViewModifier {
    @State private var space = FoldSpace()

    func body(content: Content) -> some View {
        #if os(iOS)
        if #available(iOS 27.1, *) {
            content
                .padding(.leading, space.leading)
                .padding(.trailing, space.trailing)
                .padding(.bottom, space.bottom)
                .frame(maxWidth: .infinity)
                .onGeometryChange(for: FoldSpace.self) { proxy in
                    FoldSpace(proxy.size, division: proxy.reservedRegions(kind: .division).first?.frame)
                } action: { space = $0 }
        } else {
            content
        }
        #else
        content
        #endif
    }
}

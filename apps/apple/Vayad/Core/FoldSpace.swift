import Foundation

/// Insets for a single interactive surface. GeometryProxy reports local leading coordinates, including in RTL.
struct FoldSpace: Equatable, Sendable {
    var leading: CGFloat = 0
    var trailing: CGFloat = 0
    var bottom: CGFloat = 0

    init() {}

    init(_ size: CGSize, division: CGRect?) {
        guard let division else { return }
        let cut = CGRect(origin: .zero, size: size).intersection(division)
        guard !cut.isEmpty else { return }
        if division.height > division.width {
            // A side bar or another app may leave more space on one side.
            if cut.minX >= size.width - cut.maxX { trailing = size.width - cut.minX }
            else { leading = cut.maxX }
        } else if cut.minY > 0 {
            // A scrollable form fits above the fold even when the keyboard covers the lower pane.
            bottom = size.height - cut.minY
        }
    }
}

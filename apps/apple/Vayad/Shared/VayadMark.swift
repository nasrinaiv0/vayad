import SwiftUI

/// The dispatch mark follows the two original paths in public/vayad-dispatch.svg.
struct VayadMark: View {
    @Environment(\.colorScheme) private var scheme
    var tile = true
    var body: some View {
        let dark = scheme == .dark
        ZStack {
            if tile {
                GeometryReader { bounds in
                    RoundedRectangle(cornerRadius: bounds.size.width * 24 / 104)
                        .fill(dark ? Color(red: 27/255, green: 27/255, blue: 29/255) : .white)
                }
            }
            Fold(dx: 13, dy: 10).fill(Color(red: 209/255, green: 185/255, blue: 57/255))
            Fold(dx: 3, dy: 1).fill(dark ? Color(red: 246/255, green: 247/255, blue: 250/255) : .black)
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private struct Fold: Shape {
        let dx: CGFloat
        let dy: CGFloat
        func path(in rect: CGRect) -> Path {
            func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                CGPoint(x: rect.minX + (x + dx - 5) * rect.width / 104,
                        y: rect.minY + (y + dy - 2) * rect.height / 104)
            }
            var path = Path()
            path.move(to: p(16,38))
            path.addLine(to: p(79,17))
            path.addQuadCurve(to: p(83,22), control: p(86,15))
            path.addLine(to: p(60,82))
            path.addQuadCurve(to: p(54,82), control: p(58,87))
            for point in [p(39,60), p(65,34), p(33,54), p(15,45)] { path.addLine(to: point) }
            path.addQuadCurve(to: p(16,38), control: p(9,41))
            path.closeSubpath()
            return path
        }
    }
}

import SwiftUI

/// The dispatch mark follows the two original paths in public/vayad-dispatch.svg.
struct VayadMark: View {
    var tile = true
    var body: some View {
        ZStack {
            if tile { RoundedRectangle(cornerRadius: 11, style: .continuous).fill(Color(white: 0.11)) }
            Fold(dx: 13, dy: 10).fill(Color(red: 0.82, green: 0.73, blue: 0.22))
            Fold(dx: 3, dy: 1).fill(Color(white: 0.97))
        }
        .aspectRatio(1, contentMode: .fit)
        .accessibilityHidden(true)
    }

    private struct Fold: Shape {
        let dx: CGFloat
        let dy: CGFloat
        func path(in rect: CGRect) -> Path {
            func p(_ x: CGFloat, _ y: CGFloat) -> CGPoint {
                CGPoint(x: rect.minX + (x + dx) * rect.width / 112,
                        y: rect.minY + (y + dy) * rect.height / 112)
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

import SwiftUI

/// The request owns this view's lifetime. Never hold content back to finish the fold.
struct DocumentLoadingStyle: ProgressViewStyle {
    func makeBody(configuration: Configuration) -> some View {
        VStack(spacing: 6) {
            DispatchFlight()
                .frame(width: 90, height: 46)
                .accessibilityHidden(true)
            configuration.label
        }
        .font(.subheadline)
    }
}

private struct DispatchFlight: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var progress: CGFloat = 0

    var body: some View {
        FoldingPlane(progress: reduceMotion ? 1 : progress)
            .fill(Color(white: 0.97))
            .shadow(color: Color(red: 0.82, green: 0.73, blue: 0.22), radius: 0, x: 3, y: 3)
            .background(Color(white: 0.11), in: Capsule())
            .onAppear {
                guard !reduceMotion else { progress = 1; return }
                withAnimation(.linear(duration: 0.82)) { progress = 1 }
            }
    }
}

/// The two wings of the Dispatch mark become the folder tab and its front panel.
private struct FoldingPlane: Shape {
    var progress: CGFloat
    var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func path(in rect: CGRect) -> Path {
        let flight = min(progress / 0.66, 1)
        let crease = max((progress - 0.58) / 0.42, 0)
        let fold = crease * crease * (3 - 2 * crease)
        let scale = min(rect.width / 3, rect.height / 1.6) / 100
        let x = rect.midX - rect.width * 0.33 * (1 - flight)
        let y = rect.midY + rect.height * (1 - flight) * (0.16 - flight)

        // Coordinates on a 100-unit square, first in flight and then in the folder.
        func point(_ u: CGFloat, _ v: CGFloat, _ endU: CGFloat, _ endV: CGFloat) -> CGPoint {
            CGPoint(x: x + scale * (u - 50 + fold * (endU - u)),
                    y: y + scale * (v - 50 + fold * (endV - v)))
        }

        var path = Path()
        path.move(to: point(16, 38, 15, 16))
        path.addLine(to: point(38, 31, 38, 16))
        path.addLine(to: point(52, 26, 49, 27))
        path.addLine(to: point(79, 17, 85, 27))
        path.addQuadCurve(to: point(83, 22, 91, 33), control: point(86, 15, 91, 27))
        path.addLine(to: point(65, 34, 91, 42))
        path.addLine(to: point(33, 54, 9, 42))
        path.addLine(to: point(15, 45, 9, 22))
        path.addQuadCurve(to: point(16, 38, 15, 16), control: point(9, 41, 9, 16))
        path.closeSubpath()

        path.move(to: point(83, 22, 91, 49))
        path.addLine(to: point(60, 82, 91, 78))
        path.addQuadCurve(to: point(54, 82, 85, 84), control: point(58, 87, 91, 84))
        path.addLine(to: point(39, 60, 15, 84))
        path.addQuadCurve(to: point(39, 60, 9, 78), control: point(39, 60, 9, 84))
        path.addLine(to: point(65, 34, 9, 49))
        path.closeSubpath()
        return path
    }
}

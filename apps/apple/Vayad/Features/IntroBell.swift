import SwiftUI

/// The bell from the website's header, in the same 24 point box. It swings from its top, and its loose clapper swings the other way.
struct IntroBell: View {
    let swing: Double
    let clapper: Double
    let side: CGFloat

    var body: some View {
        let line = StrokeStyle(lineWidth: 2.2 * side / 24, lineCap: .round, lineJoin: .round)
        ZStack {
            Dome().stroke(style: line)
            Clapper().stroke(style: line).offset(x: clapper * side / 24)
        }
        .frame(width: side, height: side)
        .rotationEffect(.degrees(swing), anchor: UnitPoint(x: 0.5, y: 0.16))
    }

    private struct Dome: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: 12, y: 3.9))
                path.addCurve(to: CGPoint(x: 6.3, y: 9.75), control1: CGPoint(x: 8.55, y: 3.9), control2: CGPoint(x: 6.3, y: 6.45))
                path.addCurve(to: CGPoint(x: 4.8, y: 14.5), control1: CGPoint(x: 6.3, y: 12.1), control2: CGPoint(x: 5.7, y: 13.2))
                path.addCurve(to: CGPoint(x: 5.8, y: 16.68), control1: CGPoint(x: 4.02, y: 15.62), control2: CGPoint(x: 4.5, y: 16.55))
                path.addCurve(to: CGPoint(x: 18.2, y: 16.68), control1: CGPoint(x: 9.9, y: 17.1), control2: CGPoint(x: 14.1, y: 17.1))
                path.addCurve(to: CGPoint(x: 19.2, y: 14.5), control1: CGPoint(x: 19.5, y: 16.55), control2: CGPoint(x: 19.98, y: 15.62))
                path.addCurve(to: CGPoint(x: 17.7, y: 9.75), control1: CGPoint(x: 18.3, y: 13.2), control2: CGPoint(x: 17.7, y: 12.1))
                path.addCurve(to: CGPoint(x: 12, y: 3.9), control1: CGPoint(x: 17.7, y: 6.45), control2: CGPoint(x: 15.45, y: 3.9))
                path.closeSubpath()
            }
            .applying(CGAffineTransform(scaleX: rect.width / 24, y: rect.height / 24))
        }
    }

    private struct Clapper: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: 10.15, y: 19.4))
                path.addCurve(to: CGPoint(x: 12, y: 20.5), control1: CGPoint(x: 10.6, y: 20.15), control2: CGPoint(x: 11.2, y: 20.5))
                path.addCurve(to: CGPoint(x: 13.85, y: 19.4), control1: CGPoint(x: 12.8, y: 20.5), control2: CGPoint(x: 13.4, y: 20.15))
            }
            .applying(CGAffineTransform(scaleX: rect.width / 24, y: rect.height / 24))
        }
    }
}

/// The two strokes beside a ringing bell, above its circle so that they clear the line, the sheet and the card.
struct IntroWaves: View {
    let amount: Double
    let unit: CGFloat

    var body: some View {
        Strokes().stroke(style: StrokeStyle(lineWidth: 0.24 * unit, lineCap: .round))
            .frame(width: 6 * unit, height: 6 * unit)
            .scaleEffect(0.84 + 0.24 * IntroMotion.out(amount))
            .opacity(IntroMotion.track(amount, [(0, 0), (0.35, 1), (1, 0)]))
    }

    private struct Strokes: Shape {
        func path(in rect: CGRect) -> Path {
            let middle = CGPoint(x: rect.midX, y: rect.midY), radius = rect.width * 2.3 / 6
            var path = Path()
            for middleAngle in [-45.0, -135] {
                var stroke = Path()
                stroke.addArc(center: middle, radius: radius, startAngle: .degrees(middleAngle - 15.5), endAngle: .degrees(middleAngle + 15.5), clockwise: false)
                path.addPath(stroke)
            }
            return path
        }
    }
}

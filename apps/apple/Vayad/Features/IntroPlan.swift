import SwiftUI

/// A reminder plan in the shapes of the Automation page. A step is added with the plus, then the preview runs: the light
/// stands still at each circle, the circle fills from the point it touches, the bell rings, and only then the light leaves.
struct IntroPlan: View {
    private typealias Clock = IntroPlanClock
    private static let lemon = Color("AccentColor")
    private static let ink = Color(red: 0.11, green: 0.102, blue: 0.012)
    private static let grey = Color(white: 0.24)

    let time: TimeInterval
    let unit: CGFloat
    private var u: Double { Double(unit) }
    private var cards: Double { Clock.x + Clock.radius + 1.1 }

    var body: some View {
        let moments = Clock.stops.indices.map { at in
            IntroStopMoment(Clock.stops[at], after: at == 0 ? Clock.pill : Clock.stops[at - 1].y, at: time)
        }
        ZStack(alignment: .topLeading) {
            lines
            ForEach(Clock.stops.indices, id: \.self) { at in
                light(Clock.stops[at], moments[at], after: at == 0 ? Clock.pill : Clock.stops[at - 1].y)
            }
            ForEach(Clock.stops.indices, id: \.self) { at in
                node(Clock.stops[at], moments[at])
                IntroPlanCard(stop: Clock.stops[at], moment: moments[at], time: time, unit: u)
                    .offset(x: cards * u, y: (Clock.stops[at].y - 3) * u)
            }
            preview
            plus
        }
        .frame(width: 36 * unit, height: 42 * unit, alignment: .topLeading)
    }

    /// 0, then 1 at two fifths of the way, then 0 again: a button that is pressed.
    private func pressed(_ from: Double) -> Double {
        1 - 0.16 * IntroMotion.track(IntroMotion.ramp(time, from: from, for: 0.32), [(0, 0), (0.4, 1), (1, 0)])
    }

    // MARK: The line and its light

    private var grown: Double { IntroMotion.inOut(IntroMotion.ramp(time, from: Clock.grows, for: 0.7)) }

    private var lines: some View {
        let drawn = IntroMotion.out(IntroMotion.ramp(time, from: Clock.line, for: 0.9))
        let gone = IntroMotion.into(IntroMotion.ramp(time, from: Clock.cancels, for: 0.46))
        let top = Clock.paid.y, reach = Clock.added.y - Clock.paid.y
        return ZStack(alignment: .topLeading) {
            bar(from: Clock.pill, to: Clock.pill + (top - Clock.pill) * drawn, Self.grey)
            bar(from: top + reach * gone, to: top + reach * grown, Self.grey)
        }
    }

    private func bar(from top: Double, to bottom: Double, _ colour: Color) -> some View {
        Rectangle().fill(colour).frame(width: 0.22 * u, height: max(0, bottom - top) * u)
            .offset(x: (Clock.x - 0.11) * u, y: top * u)
    }

    private func light(_ stop: IntroStop, _ now: IntroStopMoment, after previous: Double) -> some View {
        let from = previous + Clock.radius, to = stop.y - Clock.radius
        return ZStack(alignment: .topLeading) {
            if now.lit > 0 { bar(from: from, to: from + (to - from) * now.lit, Self.lemon) }
            if let y = now.light {
                Circle().fill(Self.lemon).frame(width: 2 * Clock.light * u, height: 2 * Clock.light * u)
                    .offset(x: (Clock.x - Clock.light) * u, y: (y - Clock.light) * u)
            }
        }
    }

    // MARK: The circles

    private func node(_ stop: IntroStop, _ now: IntroStopMoment) -> some View {
        let dropped = stop.id == .after ? IntroMotion.out(IntroMotion.ramp(time, from: Clock.cancels + 0.3, for: 0.46)) : 0
        let side: Double = 2 * Clock.radius * u, icon: Double = IntroMotion.spring(now.icon)
        let settled: Double = 0.3 + 0.7 * icon, tilt: Double = -24 * (1 - icon), size: Double = (0.3 + 0.7 * now.shown) * now.land
        let left: Double = (Clock.x - Clock.radius) * u, top: Double = (stop.y - Clock.radius) * u
        return ZStack {
            if stop.id == .paid, let hit = stop.run?.upperBound { ripple(hit + 0.3) }
            Circle().fill(.black).overlay { Circle().strokeBorder(Color(white: 0.48), lineWidth: 0.26 * u) }
                .scaleEffect(1 - 0.56 * dropped)
            if now.fill > 0 {
                // Half a point more than its ring, so no grey edge shows beside the colour.
                Circle().fill(Self.lemon).padding(-0.5).clipShape(IntroPour(amount: now.fill))
                Group {
                    if stop.id == .paid { Image(systemName: "checkmark").font(.system(size: 1.6 * u, weight: .heavy)) } else {
                        IntroBell(swing: now.swing, clapper: now.clapper, side: 2.3 * unit)
                    }
                }
                .foregroundStyle(Self.ink)
                .scaleEffect(settled).rotationEffect(.degrees(tilt)).opacity(min(1, now.icon * 3))
                if now.wave > 0 { IntroWaves(amount: now.wave, unit: unit).foregroundStyle(Self.lemon) }
            }
        }
        .frame(width: side, height: side)
        .scaleEffect(size)
        .opacity(min(1, max(0, now.shown) * 1.5))
        .offset(x: left, y: top)
    }

    /// One ring that opens around the payment.
    private func ripple(_ from: Double) -> some View {
        let open = IntroMotion.ramp(time, from: from, for: 0.82), size: Double = 1 + IntroMotion.out(open)
        let seen: Double = open == 0 || open == 1 ? 0 : 0.9 * (1 - open)
        return Circle().strokeBorder(Self.lemon, lineWidth: 0.2 * u).scaleEffect(size).opacity(seen)
    }

    // MARK: The two buttons

    private var preview: some View {
        let enter = IntroMotion.ramp(time, from: Clock.line, for: 0.46)
        let size: Double = (0.3 + 0.7 * IntroMotion.spring(enter)) * pressed(Clock.preview)
        return HStack(spacing: 0.6 * u) {
            Image(systemName: "play.fill").font(.system(size: 1.05 * u)).foregroundStyle(Self.lemon)
            Text("Preview").font(.system(size: 1.35 * u, weight: .semibold, design: .rounded)).foregroundStyle(.white)
        }
        .padding(.leading, 1.1 * u).padding(.trailing, 1.35 * u).frame(height: 3.1 * u)
        .background(Color(white: 0.17), in: Capsule())
        .scaleEffect(size).opacity(min(1, enter * 2))
        .position(x: Clock.x * u, y: Clock.pill * u)
    }

    private var plus: some View {
        let enter = IntroMotion.ramp(time, from: Clock.plus, for: 0.42)
        let closes = IntroMotion.ramp(time, from: Clock.grows + 0.6, for: 0.26)
        let tap = IntroMotion.ramp(time, from: Clock.press, for: 0.48)
        let size: Double = (0.3 + 0.7 * IntroMotion.spring(enter)) * pressed(Clock.press) * (1 - 0.3 * closes)
        let seen: Double = min(1, enter * 2) * (1 - closes), y: Double = Clock.paid.y + (Clock.added.y - Clock.paid.y) * grown
        return ZStack {
            Circle().fill(Color(white: 0.2))
            Circle().fill(.white).scaleEffect(0.7 + tap).opacity(tap == 0 ? 0 : 0.5 * (1 - tap))
            Image(systemName: "plus").font(.system(size: 1.6 * u, weight: .bold)).foregroundStyle(.white)
        }
        .frame(width: 2 * Clock.radius * u, height: 2 * Clock.radius * u)
        .scaleEffect(size)
        .opacity(seen)
        .position(x: Clock.x * u, y: y * u)
    }
}

/// Colour that spreads from the top of a circle, where the light touches it.
private struct IntroPour: Shape {
    let amount: Double
    func path(in rect: CGRect) -> Path {
        let reach = rect.width * 1.02 * amount
        return Path(ellipseIn: CGRect(x: rect.midX - reach, y: rect.minY - reach, width: 2 * reach, height: 2 * reach))
    }
}

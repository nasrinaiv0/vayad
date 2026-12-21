import SwiftUI

/// Continuous laps while visible. A slice of the eight-pose atlas advances while the plane banks.
struct FoxChase: View {
    var duration: TimeInterval = 4.8
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @State private var start = Date()
    @AppStorage("vayad.reduceMotion") private var lessMotion = false

    var body: some View {
        GeometryReader { geometry in
            if reduced || lessMotion || phase != .active {
                frame(at:1, size:geometry.size)
            } else {
                TimelineView(.animation(minimumInterval:1.0 / 30.0)) { tick in
                    let progress = max(0, tick.date.timeIntervalSince(start) / max(0.5, duration)).truncatingRemainder(dividingBy: 1)
                    frame(at:CGFloat(progress), size:geometry.size)
                }
            }
        }
        .clipped()
        .accessibilityHidden(true)
        .allowsHitTesting(false)
        .onAppear { start = Date() }
    }

    private func frame(at t: CGFloat, size: CGSize) -> some View {
        let flight = FoxFlight(progress:t, size:size)
        let side = flight.fox.width
        let running = t >= 0.08 && t < 0.92
        let pose = Int(t * CGFloat(duration) * 11) % 8
        let back = t > 0.32 && t < 0.65
        return ZStack {
            if running {
                Image("VayadWalk")
                    .resizable()
                    .frame(width:side * 4, height:side * 2)
                    .offset(x:-CGFloat(pose % 4) * side, y:-CGFloat(pose / 4) * side)
                    .frame(width:side, height:side, alignment:.topLeading)
                    .clipped()
                    .scaleEffect(x:back ? -1 : 1, y:1)
                    .position(x:flight.fox.midX, y:flight.fox.midY)
            } else {
                Image("VayadFox").resizable().scaledToFit()
                    .frame(width:side, height:side)
                    .position(x:flight.fox.midX, y:flight.fox.midY)
            }
            if !reduced && !lessMotion && phase == .active {
                ForEach(1...2, id:\.self) { i in
                    let lag = CGFloat(i) * 0.023
                    let point = FoxFlight(progress:t < lag ? t + 1 - lag : t - lag, size:size).plane
                    let diameter = side * (i == 1 ? 0.04 : 0.028)
                    if !flight.fox.contains(point) {
                        Circle().fill(Color.orange.opacity(i == 1 ? 0.64 : 0.38))
                            .frame(width:diameter, height:diameter).position(point)
                    }
                }
            }
            VayadMark()
                .frame(width:flight.wing, height:flight.wing)
                .shadow(color:.orange.opacity(0.7), radius:2, y:1)
                .rotationEffect(.degrees(Double(flight.angle)))
                .position(flight.plane)
        }.frame(width:size.width, height:size.height)
    }
}

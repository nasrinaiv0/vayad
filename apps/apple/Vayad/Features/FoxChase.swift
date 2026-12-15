import SwiftUI

/// One finite lap. A slice of the eight-pose atlas advances while the plane banks.
struct FoxChase: View {
    var duration: TimeInterval = 4.8
    @Environment(\.accessibilityReduceMotion) private var reduced
    @Environment(\.scenePhase) private var phase
    @State private var start = Date()
    @State private var finished = false

    var body: some View {
        GeometryReader { geometry in
            if reduced || finished || phase != .active {
                frame(at:1, size:geometry.size)
            } else {
                TimelineView(.animation(minimumInterval:1.0 / 30.0)) { tick in
                    let progress = max(0, min(1, tick.date.timeIntervalSince(start) / duration))
                    frame(at:CGFloat(progress), size:geometry.size)
                }
            }
        }
        .clipped()
        .accessibilityHidden(true)
        .allowsHitTesting(false)
        .task(id:reduced) {
            guard !reduced else { return }
            start = Date()
            finished = false
            do { try await Task.sleep(for:.seconds(duration)) } catch { return }
            finished = true
        }
    }

    private func frame(at t: CGFloat, size: CGSize) -> some View {
        let side = min(size.height * 0.78, size.width * 0.40)
        let running = t >= 0.08 && t < 0.92
        let pose = Int(t * CGFloat(duration) * 11) % 8
        let back = t > 0.32 && t < 0.65
        let x = interpolate(t, [(0.08,0), (0.3,0.27), (0.32,0.27), (0.63,-0.27), (0.65,-0.27), (0.92,0)])
        let px = interpolate(t, [(0,0.18), (0.21,0.39), (0.26,0.37), (0.55,-0.36), (0.6,-0.39), (0.65,-0.34), (0.86,0.12), (1,0.18)])
        let py = interpolate(t, [(0,0.2), (0.16,0.34), (0.26,0.15), (0.55,0.5), (0.61,0.4), (0.71,0.15), (0.86,0.28), (1,0.2)])
        let angle = interpolate(t, [(0,-6), (0.17,54), (0.26,-110), (0.3,-158), (0.54,-170), (0.61,-65), (0.73,23), (0.85,35), (1,-6)])
        return ZStack {
            if running {
                Image("VayadWalk")
                    .resizable()
                    .frame(width:side * 4, height:side * 2)
                    .offset(x:-CGFloat(pose % 4) * side, y:-CGFloat(pose / 4) * side)
                    .frame(width:side, height:side, alignment:.topLeading)
                    .clipped()
                    .scaleEffect(x:back ? -1 : 1, y:1)
                    .position(x:size.width * (0.5 + x), y:size.height - side / 2)
            } else {
                Image("VayadFox").resizable().scaledToFit()
                    .frame(width:side, height:side)
                    .position(x:size.width / 2, y:size.height - side / 2)
            }
            Image(systemName:"paperplane.fill")
                .resizable().scaledToFit().foregroundStyle(.white, .yellow)
                .frame(width:side * 0.22, height:side * 0.22)
                .shadow(color:.orange.opacity(0.7), radius:2, y:1)
                .rotationEffect(.degrees(Double(angle)))
                .position(x:size.width * (0.5 + px), y:size.height * py)
        }.frame(width:size.width, height:size.height)
    }

    private func interpolate(_ t: CGFloat, _ points: [(CGFloat,CGFloat)]) -> CGFloat {
        for (a,b) in zip(points, points.dropFirst()) where t <= b.0 {
            return a.1 + (b.1 - a.1) * max(0, t - a.0) / (b.0 - a.0)
        }
        return points.last?.1 ?? 0
    }
}

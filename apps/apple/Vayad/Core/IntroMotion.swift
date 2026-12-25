import Foundation

/// The film's motion, worked out from the time alone. Nothing here keeps state, so any moment can be drawn.
enum IntroMotion {
    /// 0 before `from`, 1 after `length` seconds, and even in between.
    static func ramp(_ time: Double, from: Double, for length: Double) -> Double {
        min(1, max(0, (time - from) / length))
    }
    /// Arrives fast and settles gently.
    static func out(_ x: Double) -> Double { 1 - pow(1 - x, 4) }
    static func inOut(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(2 - 2 * x, 3) / 2 }
    static func into(_ x: Double) -> Double { x * x * x }
    /// Goes a little past its place and comes back, like a spring.
    static func spring(_ x: Double) -> Double { 1 + 2.3 * pow(x - 1, 3) + 1.3 * pow(x - 1, 2) }

    /// A value that passes through each stop, easing between them.
    static func track(_ x: Double, _ stops: [(at: Double, value: Double)]) -> Double {
        guard let first = stops.first, let last = stops.last else { return 0 }
        if x <= first.at { return first.value }
        for (a, b) in zip(stops, stops.dropFirst()) where x <= b.at {
            let t = (x - a.at) / (b.at - a.at)
            return a.value + (b.value - a.value) * t * t * (3 - 2 * t)
        }
        return last.value
    }
}

/// Place, turn (in degrees), size and visibility, in the stage's units.
struct IntroPose: Equatable {
    var x = 0.0, y = 0.0, z = 0.0
    var tilt = 0.0, turn = 0.0, roll = 0.0
    var scale = 1.0, opacity = 1.0

    func toward(_ end: IntroPose, _ t: Double) -> IntroPose {
        func mix(_ a: Double, _ b: Double) -> Double { a + (b - a) * t }
        return IntroPose(x: mix(x, end.x), y: mix(y, end.y), z: mix(z, end.z),
                         tilt: mix(tilt, end.tilt), turn: mix(turn, end.turn), roll: mix(roll, end.roll),
                         scale: mix(scale, end.scale), opacity: mix(opacity, end.opacity))
    }
}

/// Draws a flat sheet of 21 by 28 units as seen by the camera, in the sheet's own coordinates.
struct IntroLens {
    /// Rows of the plane's projection: x, y and depth, for a point (x, y, 1).
    private(set) var rows: [[Double]]

    private static let distance = 95.0
    /// The point the camera looks at, seen from the sheet's top left corner.
    private static let eye = (x: 10.5, y: 11.64)

    init(pose: IntroPose, hinge: Double = 0, flight: IntroPose = IntroPose()) {
        // The sheet's origin and its two edges are three points in space. Moving those moves every point on it.
        func place(_ x: Double, _ y: Double, _ z: Double, moving: Double) -> [Double] {
            var p = Self.turn([x, y, z], about: 1, by: hinge)
            for step in [pose, flight] {
                p = p.map { $0 * step.scale }
                p = Self.turn(p, about: 2, by: step.roll)
                p = Self.turn(p, about: 1, by: step.turn)
                p = Self.turn(p, about: 0, by: step.tilt)
                p = [p[0] + step.x * moving, p[1] + step.y * moving, p[2] + step.z * moving]
            }
            return p
        }
        let across = place(1, 0, 0, moving: 0), down = place(0, 1, 0, moving: 0)
        let corner = place(-10.5, -14, 0, moving: 1)
        let origin = [corner[0], corner[1] + 14 - Self.eye.y, corner[2]]
        let depth = [-across[2] / Self.distance, -down[2] / Self.distance, 1 - origin[2] / Self.distance]
        rows = [
            (0...2).map { [across[0], down[0], origin[0]][$0] + Self.eye.x * depth[$0] },
            (0...2).map { [across[1], down[1], origin[1]][$0] + Self.eye.y * depth[$0] },
            depth,
        ]
    }

    func project(_ x: Double, _ y: Double) -> (x: Double, y: Double) {
        func row(_ i: Int) -> Double { rows[i][0] * x + rows[i][1] * y + rows[i][2] }
        return (row(0) / row(2), row(1) / row(2))
    }

    private static func turn(_ p: [Double], about axis: Int, by degrees: Double) -> [Double] {
        let c = cos(degrees * .pi / 180), s = sin(degrees * .pi / 180)
        switch axis {
        case 0: return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c]
        case 1: return [p[0] * c + p[2] * s, p[1], p[2] * c - p[0] * s]
        default: return [p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2]]
        }
    }
}

/// The last scene: the sheet folds along its middle into the paper plane and flies away.
struct IntroShare {
    let fold: Double
    let shade: Double
    let body: IntroPose
    let flight: IntroPose
    var left: Double { 18 * fold }
    var right: Double { 30 * fold }

    init(time: Double) {
        fold = IntroMotion.inOut(IntroMotion.ramp(time, from: 1.8, for: 1.25))
        shade = IntroMotion.ramp(time, from: 2.05, for: 0.9)
        body = IntroPose().toward(IntroPose(tilt: 24, roll: 42, scale: 0.58), fold)
        let away = IntroMotion.ramp(time, from: 2.95, for: 1.9)
        func move(_ back: Double, _ out: Double) -> Double { IntroMotion.track(IntroMotion.into(away) * 0.7 + away * 0.3, [(0, 0), (0.22, back), (1, out)]) }
        flight = IntroPose(x: move(-3, 34), y: move(3, -34), z: move(-4, -60), roll: move(-10, 14))
    }
}

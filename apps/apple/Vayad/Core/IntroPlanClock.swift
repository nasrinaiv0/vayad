import Foundation

/// One circle on the plan's line. The light leaves for it at the start of `run` and stands still at it at the end.
struct IntroStop: Identifiable {
    enum Kind: String { case before, due, paid, after }
    let id: Kind
    let y: Double
    let label: String
    let when: String
    let shows: Double
    var run: ClosedRange<Double>?
}

/// The plan scene's clock, in seconds from its start, and its measures, in the stage's units (36 across, 42 down).
/// The numbers are the website's PLAN and PLAN_STOPS. tests/test_introduction.py keeps both the same.
enum IntroPlanClock {
    static let line = 0.5, plus = 1.0, press = 1.55, grows = 1.75, preview = 2.65, money = 5.75, cancels = 7.5
    static let fill = 0.4, settle = 0.26, ring = 0.42
    static let x = 16.8, radius = 1.7, light = 0.75, pill = 3.2

    static let stops = [
        IntroStop(id: .before, y: 11, label: "3 days before", when: "25 February", shows: 0.65, run: 2.85...3.45),
        IntroStop(id: .due, y: 19, label: "On the due date", when: "28 February", shows: 0.8, run: 4.4...5.05),
        paid,
        added,
    ]
    static let paid = IntroStop(id: .paid, y: 27, label: "Paid in full", when: "4 March", shows: 5.85, run: 6.1...6.75)
    /// The step that the plus adds. The money comes first, so it is cancelled.
    static let added = IntroStop(id: .after, y: 35, label: "7 days after", when: "7 March", shows: 2.25)
}

/// Where one stop and its light are at a moment. Everything runs from 0 to 1 and follows from the time alone.
struct IntroStopMoment {
    let shown: Double, card: Double
    /// The yellow line behind the light, how full the circle is, its icon, and its words.
    let lit: Double, fill: Double, icon: Double, bright: Double
    /// The circle's size: it gives way when the light lands, and grows a little.
    let land: Double
    /// The bell: its swing in degrees, the loose clapper's in the icon's points, and how far the strokes beside it have opened.
    let swing: Double, clapper: Double, wave: Double
    /// The light's place from the top of the stage, or nil while there is no light for this stop.
    let light: Double?

    init(_ stop: IntroStop, after previous: Double, at time: Double) {
        typealias Clock = IntroPlanClock
        shown = IntroMotion.spring(IntroMotion.ramp(time, from: stop.shows, for: 0.46))
        card = IntroMotion.out(IntroMotion.ramp(time, from: stop.shows + 0.08, for: 0.52))
        let rings = stop.id == .paid ? 0 : IntroMotion.ramp(time, from: (stop.run?.upperBound ?? .infinity) + Clock.ring, for: 1)
        swing = IntroMotion.track(rings, [(0, 0), (0.13, 17), (0.32, -14), (0.5, 10), (0.67, -6), (0.83, 3), (1, 0)])
        clapper = IntroMotion.track(rings, [(0, 0), (0.18, -2), (0.37, 2), (0.55, -1.4), (0.72, 0.8), (1, 0)])
        wave = rings < 0.12 || rings >= 0.8 ? 0 : (rings - 0.12).truncatingRemainder(dividingBy: 0.34) / 0.34
        guard let run = stop.run else {
            (lit, fill, icon, bright, land, light) = (0, 0, 0, 1, 1, nil)
            return
        }
        let hit = run.upperBound
        lit = IntroMotion.inOut(IntroMotion.ramp(time, from: run.lowerBound, for: hit - run.lowerBound))
        fill = IntroMotion.inOut(IntroMotion.ramp(time, from: hit, for: Clock.fill))
        icon = IntroMotion.ramp(time, from: hit + Clock.settle, for: 0.42)
        bright = IntroMotion.ramp(time, from: hit + 0.12, for: 0.36)
        land = IntroMotion.track(IntroMotion.ramp(time, from: hit, for: 0.56), [(0, 1), (0.22, 0.95), (0.62, 1.1), (1, 1)])

        let leaves = previous + Clock.radius - Clock.light
        let touches = stop.y - Clock.radius - Clock.light + 0.15
        let sinks = IntroMotion.ramp(time, from: hit, for: Clock.fill)
        light = time < run.lowerBound || sinks == 1 ? nil
            : time < hit ? leaves + (touches - leaves) * lit : touches + (stop.y - touches) * sinks * sinks
    }
}

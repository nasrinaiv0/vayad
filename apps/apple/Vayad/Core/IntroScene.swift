import Foundation

/// What the introduction may say: only what this app does today. The words match the website's (tests/test_introduction.py),
/// except for the second scene. There a message becomes a draft, and here the person fills in the invoice.
enum IntroScene: Int, CaseIterable, Identifiable {
    case open, write, style, plan, share

    var id: Int { rawValue }
    var next: IntroScene? { IntroScene(rawValue: rawValue + 1) }
    var previous: IntroScene? { IntroScene(rawValue: rawValue - 1) }

    var title: String {
        switch self {
        case .open: "Meet Vayad"
        case .write: "Write it in moments"
        case .style: "Make it yours"
        case .plan: "Plan every reminder"
        case .share: "Off it goes"
        }
    }

    var text: String {
        switch self {
        case .open: "Write it, style it, share it."
        case .write: "Add the client, the work and a price. Vayad adds it all up."
        case .style: "Add your logo, or just your business name. Premium adds more designs."
        case .plan: "Choose when to remind and when to stop, then test the plan."
        case .share: "Share a PDF that looks just like your screen."
        }
    }

    var premium: Bool { self == .plan }

    var seconds: TimeInterval {
        switch self {
        case .open: 3.8
        case .write: 5.4
        case .style: 6.2
        case .plan: 9.2
        case .share: 5.2
        }
    }

    /// The moment that tells the scene best without motion. The last scene rests before its sheet folds away.
    var still: TimeInterval { self == .share ? 1.6 : seconds }

    /// How long the film has run when this scene begins.
    var starts: TimeInterval { Self.allCases.prefix(rawValue).reduce(0) { $0 + $1.seconds } }

    /// Where the camera settles, as the sheet's place and turn in front of it.
    var camera: IntroPose {
        switch self {
        case .open: IntroPose(y: 26, z: -70, tilt: 68, opacity: 0)
        case .write: IntroPose(y: 0.5, z: 18, tilt: 7, turn: -11, roll: 0.6)
        case .style: IntroPose(y: 0.5, z: 20, tilt: 5, turn: 15, roll: -1.2)
        case .plan: IntroPose(x: -14.35, y: 0.8, z: -34, tilt: 4, turn: 39)
        case .share: IntroPose()
        }
    }
}

/// A made-up invoice, the same as the website's.
enum IntroExample {
    static let sender = "Luna & Co."
    static let client = "Mira Studio"
    static let item = "Services"
    static let detail = "3 sessions × 4,500.00"
    static let total = "13,500.00"
}

/// Keeps a scene's time, so that a held scene carries on from the same moment.
struct IntroClock: Equatable {
    private(set) var scene = IntroScene.open
    /// The scene before this one. The camera travels from there.
    private(set) var from = IntroScene.open
    /// How long this scene lasts: its picture, or its words if they need longer.
    private(set) var length = IntroScene.open.seconds
    /// Counts the scenes that were started, so the same scene can begin again.
    private(set) var take = 0
    private var played: TimeInterval = 0
    private var running: Date?

    init(now: Date) { running = now }

    var held: Bool { running == nil }

    func time(at now: Date) -> TimeInterval {
        min(length, max(0, played + (running.map { now.timeIntervalSince($0) } ?? 0)))
    }

    /// Keeps the scene on for at least this much longer. 0 gives it back its own length.
    mutating func stay(for seconds: TimeInterval, at now: Date) {
        length = max(scene.seconds, time(at: now) + seconds)
    }

    mutating func hold(at now: Date) {
        played = time(at: now)
        running = nil
    }

    mutating func resume(at now: Date) {
        if running == nil { running = now }
    }

    mutating func show(_ next: IntroScene, at now: Date) {
        from = scene
        scene = next
        length = next.seconds
        take += 1
        played = 0
        if running != nil { running = now }
    }
}

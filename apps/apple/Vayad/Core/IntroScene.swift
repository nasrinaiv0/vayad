import Foundation

/// The introduction's score sheet, the same as the website's (tests/test_introduction.py compares them). The film is one
/// continuous shot, so every time is measured from its start.
enum IntroScene: Int, CaseIterable, Identifiable {
    case open, write, style, plan, share

    static let length: TimeInterval = 45.6

    var id: Int { rawValue }
    var next: IntroScene? { IntroScene(rawValue: rawValue + 1) }
    var previous: IntroScene? { IntroScene(rawValue: rawValue - 1) }
    var end: TimeInterval { next?.start ?? Self.length }
    /// Its designs or features need a plan, so its text carries the tag.
    var premium: Bool { self == .plan }

    var start: TimeInterval {
        switch self {
        case .open: 0
        case .write: 7.2
        case .style: 14.4
        case .plan: 21.6
        case .share: 38.4
        }
    }

    /// The moment that shows the scene finished, for someone who steps through a still film.
    var still: TimeInterval {
        switch self {
        case .open: 6.1
        case .write: 13.8
        case .style: 20.7
        case .plan: 34.78
        case .share: 44.4
        }
    }

    var title: String {
        switch self {
        case .open: "Meet Vayad"
        case .write: "Just say it, like a message"
        case .style: "Then make it yours"
        case .plan: "Plan every reminder"
        case .share: "And off it goes"
        }
    }

    /// Words as the narrator says them. They are also the captions.
    var said: [IntroLine] {
        switch self {
        case .open: [
            IntroLine(.title, "You did the work.", at: 0.9, until: 1.9),
            IntroLine(.line, "Asking to be paid should feel easy.", at: 2.2, until: 4.2),
            IntroLine(.title, "Meet Vayad.", at: 4.8, until: 5.8),
        ]
        case .write: [
            IntroLine(.title, "Just say it, like a message.", at: 7.6, until: 9.2),
            IntroLine(.line, "Aries turns one line into an invoice.", at: 9.9, until: 12.1),
            IntroLine(.line, "You check it before you use it.", at: 12.3, until: 13.9),
        ]
        case .style: [
            IntroLine(.title, "Then make it yours.", at: 14.7, until: 15.9),
            IntroLine(.line, "Add your logo, or simply your name.", at: 16.3, until: 18.4),
            IntroLine(.line, "Premium adds even more designs.", at: 18.9, until: 20.8),
        ]
        case .plan: [
            IntroLine(.title, "People forget.", at: 21.95, until: 23),
            IntroLine(.line, "That’s okay.", at: 23.1, until: 24),
            IntroLine(.title, "Plan every reminder.", at: 24.25, until: 25.65),
            IntroLine(.line, "Choose when to ask, and when to stop.", at: 25.85, until: 27.9),
            IntroLine(.line, "Then test it. Nothing is sent.", at: 28.1, until: 30.1),
            IntroLine(.line, "It checks for payments and replies first.", at: 31.6, until: 33.7),
            IntroLine(.line, "Once it’s paid, the reminders stop.", at: 34.9, until: 36.9),
        ]
        case .share: [
            IntroLine(.line, "Share a PDF that looks just like your screen.", at: 38.5, until: 40.9),
            IntroLine(.title, "And off it goes!", at: 41.2, until: 42.2),
            IntroLine(.line, "Ready when you are.", at: 43.2, until: 44.3),
        ]
        }
    }

    /// The scene in one paragraph, for a still picture and for a screen reader.
    var text: String {
        said.filter { !$0.text.hasPrefix(title) }.map(\.text).joined(separator: " ")
    }

    static func at(_ time: TimeInterval) -> IntroScene {
        allCases.last { $0.start <= time } ?? .open
    }
}

/// One sentence, large or small, from the moment the narrator starts it to the moment it is over.
struct IntroLine: Equatable {
    enum Kind { case title, line }
    let kind: Kind
    let text: String
    let at: TimeInterval
    let until: TimeInterval

    init(_ kind: Kind, _ text: String, at: TimeInterval, until: TimeInterval) {
        self.kind = kind
        self.text = text
        self.at = at
        self.until = until
    }
}

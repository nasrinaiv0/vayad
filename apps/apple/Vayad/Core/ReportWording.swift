import Foundation

/// The web app's words for a report about something AI made (apps/web/src/features/chat/ReportAnswer.tsx).
extension AnswerReport.Reason {
    var title: String {
        switch self {
        case .offensive: String(localized: "Rude or hateful")
        case .unsafe: String(localized: "Harmful or unsafe")
        case .wrong: String(localized: "Wrong or misleading")
        case .other: String(localized: "Something else")
        }
    }
}

extension AnswerReport.Feature {
    var name: String {
        switch self {
        case .chat: String(localized: "Report this answer")
        case .terms: String(localized: "Report this wording")
        case .design: String(localized: "Report this design")
        case .background: String(localized: "Report this background")
        }
    }

    /// What travels with the report.
    var sent: String {
        switch self {
        case .chat: String(localized: "We send this answer with your report. We delete both after 180 days.")
        case .terms: String(localized: "We send this wording with your report. We delete both after 180 days.")
        case .design: String(localized: "We send the design’s name, its colors and your description with your report. We delete both after 180 days.")
        case .background:
            String(localized: "We send the design’s name, its colors and your description, but not the picture. Tell us what it shows. We delete both after 180 days.")
        }
    }
}

extension AnswerReport {
    static func problem(_ error: any Error) -> String {
        switch error as? APIError {
        case .server(429, let words?): words
        case .server(401, _): String(localized: "Sign in again to send your report. You can also write to support@nasrinai.com.")
        default: String(localized: "Your report wasn’t sent. Try again. You can also write to support@nasrinai.com.")
        }
    }
}

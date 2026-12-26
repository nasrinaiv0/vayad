import Foundation
import Observation

/// Where a widget, Siri or a picture test asked to go.
enum AppRoute: Equatable, Sendable {
    case newInvoice, owed, notices
    /// The invoice that is being written, for someone who wants to finish it before logging out.
    case openInvoice
    case client(String)

    init?(url: URL) {
        switch url {
        case WidgetLink.newInvoice: self = .newInvoice
        case WidgetLink.owed: self = .owed
        default: return nil
        }
    }
}

/// Holds one destination in memory until the account is open, and drops it if that takes too long.
@MainActor @Observable
final class AppRouter {
    static let shared = AppRouter()
    private static let lifetime: TimeInterval = 120
    private(set) var pending: AppRoute?
    @ObservationIgnored private var asked = Date.distantPast

    func open(_ route: AppRoute, now: Date = Date()) {
        asked = now
        pending = route
    }

    func take(now: Date = Date()) -> AppRoute? {
        guard let route = pending else { return nil }
        pending = nil
        return (0..<Self.lifetime).contains(now.timeIntervalSince(asked)) ? route : nil
    }
}

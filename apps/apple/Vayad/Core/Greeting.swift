import Foundation
import Observation

/// The greeting of the hour, on the clock of the person's own device (apps/web/src/lib/greeting.ts).
enum Greeting: Equatable, Sendable {
    case morning, afternoon, evening

    init(at date: Date, calendar: Calendar = .current) {
        switch calendar.component(.hour, from: date) {
        case 5..<12: self = .morning
        case 12..<18: self = .afternoon
        default: self = .evening
        }
    }

    var words: String {
        switch self {
        case .morning: String(localized: "Good morning")
        case .afternoon: String(localized: "Good afternoon")
        case .evening: String(localized: "Good evening")
        }
    }

    /// How long until the next full hour, when the greeting may change.
    static func untilNextHour(from date: Date, calendar: Calendar = .current) -> TimeInterval {
        let next = calendar.nextDate(after: date, matching: DateComponents(minute: 0, second: 0), matchingPolicy: .nextTime)
        return max(1, next?.timeIntervalSince(date) ?? 3600)
    }

    /// What to call someone: the first of their names. Nothing for an email address, which isn't a name.
    static func firstName(_ names: String?...) -> String {
        let name = names.lazy.compactMap { $0 }.first { $0.contains { !$0.isWhitespace } && !$0.contains("@") }
        return name?.split(whereSeparator: \.isWhitespace).first.map(String.init) ?? ""
    }
}

/// What stands beside the fox at the top of every main page. The greeting comes first. Then its line tells what matters
/// today, and Vayad doesn't greet again on every page.
@MainActor @Observable
final class Welcome {
    /// Long enough to read the greeting (apps/web/src/shell/Greeter.tsx).
    static let greetingLasts = Duration.milliseconds(3600)

    private(set) var greeting: Greeting
    /// Empty when Vayad doesn't know a name.
    private(set) var name = ""
    private(set) var isGreeted = false
    /// The fox comes up once, not on every page.
    var hasRisen = false

    init(now: Date = Date()) { greeting = Greeting(at: now) }

    var isNight: Bool { greeting == .evening }

    /// The greeting's room in the bar of a page: what the edges, the fox and the capsule with the three tools leave.
    static func room(onPage width: CGFloat) -> CGFloat { min(max(0, width - 250), width < 600 ? 140 : 240) }
    /// Less than this holds a name and no greeting.
    static let roomToGreet: CGFloat = 100

    /// `today` is what the bell found, in a few words, and empty while Vayad doesn't know.
    func line(today: String) -> String { isGreeted && !today.isEmpty ? today : greeting.words }

    /// The hour changed, or the person came back to an app that slept.
    func look(now: Date = Date()) {
        let next = Greeting(at: now)
        guard next != greeting else { return }
        greeting = next
        isGreeted = false
    }

    /// Runs while a main page is in front. The greeting has been read after a moment, and it is looked at again every hour.
    func keepTime() async {
        look()
        while !Task.isCancelled {
            if !isGreeted {
                guard (try? await Task.sleep(for: Self.greetingLasts)) != nil else { return }
                isGreeted = true
            }
            guard (try? await Task.sleep(for: .seconds(Greeting.untilNextHour(from: Date()) + 0.05))) != nil else { return }
            look()
        }
    }

    /// Without an answer the greeting stands alone, so nobody has to hear about it.
    func meet(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard let known = try? await service.greetingName(grant: grant), !Task.isCancelled else { return }
        name = known
    }
}

extension AccountService {
    /// The name in the account, or the one that came with an Apple or Google sign-in.
    func greetingName(grant: Grant) async throws -> String {
        struct Named: Decodable {
            struct Names: Decodable { let display_name, full_name, name: String? }
            let id: UUID
            let user_metadata: Names?
        }
        let reply = try await send(grant) { try databaseRequest(.get, "/auth/v1/user", token: $0.access_token) }
        let person: Named = try reply.decoded()
        guard person.id == grant.user.id else { throw APIError.decoding }
        return Greeting.firstName(person.user_metadata?.display_name, person.user_metadata?.full_name, person.user_metadata?.name)
    }
}

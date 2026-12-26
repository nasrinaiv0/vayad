import Foundation
import Observation

/// Page backgrounds that AI makes for the designs of a chat. Each is lightened for the colors of one design, so every
/// design has its own. Pictures are large: they last until the app closes and are not kept with the chat.
@MainActor @Observable
final class DesignPictures {
    struct Place: Hashable, Sendable {
        let message: ChatMessage.ID
        let index: Int
    }
    enum Picture: Equatable, Sendable {
        case painting, ready(String), failed(String)

        var address: String { if case .ready(let address) = self { address } else { "" } }
    }
    /// The service enforces this. It is shown before the first picture, when the exact count isn't known yet.
    static let mostInAMonth = 10

    /// How many this account can still make this month, once the service has said it.
    private(set) var remaining: Int?
    private var pictures: [Place: Picture] = [:]

    func picture(_ place: Place) -> Picture? { pictures[place] }

    /// Every request counts, so each waits for its button.
    func paint(_ place: Place, _ work: @Sendable () async throws -> PaintedBackground) async {
        guard pictures[place] != .painting else { return }
        pictures[place] = .painting
        let found: Picture
        do {
            let made = try await work()
            remaining = made.remaining
            found = .ready(made.image)
        } catch { found = .failed(APIError.backgroundWords(error)) }
        // The chats may have left this device meanwhile.
        if pictures[place] == .painting { pictures[place] = found }
    }

    func erase(_ place: Place) { pictures[place] = nil }

    func forget() {
        pictures = [:]
        remaining = nil
    }
}

/// A page background as the service prepared it: light enough to print words on.
struct PaintedBackground: Decodable, Equatable, Sendable {
    let image: String
    let remaining: Int?

    init(image: String, remaining: Int?) {
        self.image = image
        self.remaining = remaining
    }

    private enum CodingKeys: CodingKey { case image, remaining }

    init(from decoder: any Decoder) throws {
        let answer = try decoder.container(keyedBy: CodingKeys.self)
        image = try answer.decode(String.self, forKey: .image)
        remaining = try answer.decodeIfPresent(Int.self, forKey: .remaining)
        guard DraftImage.background(image) != nil else { throw APIError.decoding }
    }
}

/// Only the look, the kind of business and the design's colors. Never a name, a client or an amount.
struct BackgroundWish: Encodable, Equatable, Sendable {
    let category: String
    let description: String
    let palette: TemplateSpec.Palette

    init(_ look: String, on design: TemplateSpec, for business: BusinessProfile?) {
        category = (business?.category ?? .other).rawValue
        description = look.cut(to: AriesRequest.longestLook)
        palette = design.palette
    }
}

extension AccountService {
    func paintBackground(_ wish: BackgroundWish, grant: Grant) async throws -> PaintedBackground {
        try await vayad(.post, "/api/v1/designs/background", grant: grant, body: wish, wait: 40)
    }
}

extension APIError {
    /// The service explains a used up month or a description that isn't about an invoice in its own words.
    static func backgroundWords(_ error: any Error) -> String {
        switch error as? APIError {
        case .offline: String(localized: "You are offline.")
        case .server(401, _): String(localized: "Sign in again to use Aries AI.")
        case .validation(let words), .server(_, let words?): words
        default: String(localized: "The background could not be made. Try again.")
        }
    }
}

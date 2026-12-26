import Foundation

/// Up to three colours that a logo is made of, so a design can be mixed from them. The web app finds them the same way
/// (apps/web/src/features/design/spec.ts). Nothing leaves the device.
enum LogoColours {
    /// The logo is read at this many points each way.
    static let side = 48
    private static let smallShare = 0.03
    private static let blendDistance = 36.0
    private typealias Colour = [Double]

    /// `points` holds red, green, blue and alpha, from 0 to 255 and not multiplied by the alpha.
    static func find(in points: [UInt8]) -> [String] {
        var buckets: [Int: (count: Double, sum: Colour)] = [:]
        for start in stride(from: 0, to: points.count - points.count % 4, by: 4) {
            let channels = points[start..<start + 3].map(Int.init)
            // Clear edges and a white background are not the brand.
            guard points[start + 3] >= 200, channels.contains(where: { $0 <= 238 }) else { continue }
            let key = channels.reduce(0) { $0 << 3 | $1 >> 5 }
            let known = buckets[key] ?? (0, [0, 0, 0])
            buckets[key] = (known.count + 1, zip(known.sum, channels).map { $0 + Double($1) })
        }
        let found = buckets.sorted { ($0.value.count, $1.key) > ($1.value.count, $0.key) }.map(\.value)
        let total = found.reduce(0) { $0 + $1.count }
        var own: [Colour] = []
        for (count, sum) in found {
            guard count >= total * smallShare, own.count < 3 else { break }
            let colour = sum.map { $0 / count }
            if !isBlend(colour, of: own) { own.append(colour) }
        }
        return own.map { colour in "#" + colour.map { String(format: "%02X", Int($0.rounded())) }.joined() }
    }

    private static func isBlend(_ colour: Colour, of own: [Colour]) -> Bool {
        own.indices.contains { first in
            own[first...].contains { distance(colour, own[first], $0) < blendDistance }
        }
    }

    /// How far a colour is from the mixes of two others. Smoothed edges make such mixes, and they are not brand colours.
    private static func distance(_ colour: Colour, _ from: Colour, _ to: Colour) -> Double {
        let along = zip(to, from).map { $0 - $1 }, away = zip(colour, from).map { $0 - $1 }
        let length = along.reduce(0) { $0 + $1 * $1 }
        let share = length == 0 ? 0 : min(1, max(0, zip(away, along).reduce(0) { $0 + $1.0 * $1.1 } / length))
        return zip(away, along).reduce(0) { sum, pair in
            let rest = pair.0 - share * pair.1
            return sum + rest * rest
        }.squareRoot()
    }
}

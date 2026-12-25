import Foundation

/// Sums with colours written as "#0F3D2E". The web app (spec.ts, brand.ts) and the service (designs.py) do the same.
enum HexColour {
    static func isValid(_ hex: String) -> Bool {
        hex.utf8.count == 7 && hex.hasPrefix("#") && hex.utf8.dropFirst().allSatisfy { "0123456789abcdefABCDEF".utf8.contains($0) }
    }

    /// Red, green and blue from 0 to 255.
    static func channels(_ hex: String) -> [Double] {
        let value = Int(hex.dropFirst(), radix: 16) ?? 0
        return [value >> 16 & 0xFF, value >> 8 & 0xFF, value & 0xFF].map(Double.init)
    }

    static func luminance(_ hex: String) -> Double {
        zip([0.2126, 0.7152, 0.0722], channels(hex)).reduce(0) { sum, part in
            let share = part.1 / 255
            return sum + part.0 * (share <= 0.04045 ? share / 12.92 : pow((share + 0.055) / 1.055, 2.4))
        }
    }

    static func contrast(_ one: String, _ other: String) -> Double {
        let both = [luminance(one), luminance(other)]
        return ((both.max() ?? 0) + 0.05) / ((both.min() ?? 0) + 0.05)
    }

    static func mix(_ from: String, toward end: String, _ amount: Double) -> String {
        "#" + zip(channels(from), channels(end)).map { String(format: "%02X", Int(($0 + ($1 - $0) * amount + 0.5).rounded(.down))) }.joined()
    }

    static func vividness(_ hex: String) -> Double {
        let values = channels(hex), most = values.max() ?? 0
        return most < 64 ? 0 : (most - (values.min() ?? 0)) / most
    }
}

extension TemplateSpec {
    /// The design in the logo's own colours: a dark one fills the bands and the most vivid other one draws the lines.
    /// A colour that would leave text unreadable is not used.
    func branded(_ colours: [String]) -> TemplateSpec {
        let own = colours.map { $0.uppercased() }
        let vivid = Self.sorted(own.filter { HexColour.vividness($0) >= 0.35 }) { -HexColour.vividness($0) }
        let dark = own.filter { HexColour.luminance($0) <= 0.18 }
        // The first dark colour that isn't a grey, so a red and black logo gives a red design.
        var band = dark.first(where: vivid.contains) ?? Self.sorted(dark, by: HexColour.luminance).first
        if band == nil, var lead = vivid.first, HexColour.luminance(lead) <= 0.45 {
            while HexColour.luminance(lead) > 0.1 { lead = HexColour.mix(lead, toward: "#000000", 0.08) }
            band = lead
        }
        var design = self
        if let band {
            design.palette.primary = band
            design.palette.secondary = HexColour.mix(band, toward: "#FFFFFF", 0.16)
        }
        if let line = vivid.first(where: { HexColour.contrast($0, design.palette.primary) >= 2.2 }) {
            design.palette.metal = line
            design.palette.metalLight = HexColour.mix(line, toward: "#FFFFFF", 0.5)
        }
        return design
    }

    /// Equal values keep the order they came in, like the other two apps.
    private static func sorted(_ colours: [String], by weight: (String) -> Double) -> [String] {
        colours.enumerated().sorted { (weight($0.element), $0.offset) < (weight($1.element), $1.offset) }.map(\.element)
    }
}

extension TemplateSpec.Palette {
    /// Text on a band: paper or ink, whichever reads better.
    func on(_ band: String) -> String { HexColour.contrast(band, paper) >= HexColour.contrast(band, ink) ? paper : ink }
    /// Headings in the band colour when that reads on the paper, otherwise in the text colour.
    var heading: String { HexColour.contrast(primary, paper) >= 4.5 ? primary : ink }
    /// Rules in the design's metal. One as pale as the paper would disappear, so the band colour draws them.
    var rule: String { HexColour.contrast(metal, paper) >= 1.5 ? metal : heading }
}

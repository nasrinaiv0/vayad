import Foundation

/// How a premium invoice looks. The service (designs.py) and the web app (spec.ts) read the same words, and a design
/// with a word this app doesn't know fails to open instead of printing something else.
struct TemplateSpec: Codable, Hashable, Sendable {
    enum Layout: String, Codable, Sendable { case crest, banner, split, frame, minimal }
    enum Ornament: String, Codable, Sendable { case ribbon, deco, botanical, geometric, wave, none }
    enum Header: String, Codable, Sendable { case full, angled, arched, none }
    enum Table: String, Codable, Sendable { case solid, metal, outline, minimal }
    enum Totals: String, Codable, Sendable { case bar, ribbon, boxed }
    enum Footer: String, Codable, Sendable { case full, angled, wave, line }
    enum Closing: String, Codable, Sendable { case business, trust, partnership, choosing }
    /// How clearly a picture or the logo's outline shows behind the text. Designs without a choice show it fully.
    enum Backdrop: String, Codable, Sendable { case none, soft }

    struct Palette: Codable, Hashable, Sendable {
        var ink, paper, primary, secondary, metal, metalLight: String

        private enum CodingKeys: String, CodingKey { case ink, paper, primary, secondary, metal, metalLight = "metal_light" }
    }
    struct Typography: Codable, Hashable, Sendable {
        enum Display: String, Codable, Sendable { case cinzel, playfair, nunito }
        enum Labels: String, Codable, Sendable { case upper, title }
        enum Tracking: String, Codable, Sendable { case wide, normal }
        var display: Display
        var labels: Labels
        var tracking: Tracking
    }
    /// One line drawing inside a fixed part of the page, whose sides both run from 0 to 100.
    struct Shape: Codable, Hashable, Sendable {
        enum Zone: String, Codable, Sendable { case header, footer, cornerTopLeading = "corner_tl", cornerBottomTrailing = "corner_br", watermark }
        enum Ink: String, Codable, Sendable { case primary, secondary, metal, paper, ink, none }
        let zone: Zone
        let d: String
        var fill = Ink.none
        var stroke = Ink.none
        var strokeWidth = 0.0
        var opacity = 1.0

        private enum CodingKeys: String, CodingKey { case zone, d, fill, stroke, strokeWidth = "stroke_width", opacity }
    }

    var version = 1
    var name: String
    var layout: Layout
    var ornament: Ornament
    var palette: Palette
    var typography: Typography
    var header: Header
    var table: Table
    var totals: Totals
    var footer: Footer
    var closing: Closing
    var shapes: [Shape] = []
    /// Left out of the JSON when nothing is chosen, so a design keeps its exact bytes.
    var backdrop: Backdrop?
}

extension TemplateSpec {
    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        version = try record.decodeIfPresent(Int.self, forKey: .version) ?? 1
        name = try record.decode(String.self, forKey: .name)
        layout = try record.decode(Layout.self, forKey: .layout)
        ornament = try record.decode(Ornament.self, forKey: .ornament)
        palette = try record.decode(Palette.self, forKey: .palette)
        typography = try record.decode(Typography.self, forKey: .typography)
        header = try record.decode(Header.self, forKey: .header)
        table = try record.decode(Table.self, forKey: .table)
        totals = try record.decode(Totals.self, forKey: .totals)
        footer = try record.decode(Footer.self, forKey: .footer)
        closing = try record.decode(Closing.self, forKey: .closing)
        shapes = try record.decodeIfPresent([Shape].self, forKey: .shapes) ?? []
        backdrop = try record.decodeIfPresent(Backdrop.self, forKey: .backdrop)
        guard version == 1, !name.isEmpty, name.count <= 32, shapes.count <= 24 else {
            throw DecodingError.dataCorruptedError(forKey: .name, in: record, debugDescription: "Not a design this app can draw")
        }
    }
}

extension TemplateSpec.Palette {
    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        func colour(_ key: CodingKeys) throws -> String {
            let hex = try record.decode(String.self, forKey: key)
            guard HexColour.isValid(hex) else {
                throw DecodingError.dataCorruptedError(forKey: key, in: record, debugDescription: "Not a colour")
            }
            return hex
        }
        ink = try colour(.ink)
        paper = try colour(.paper)
        primary = try colour(.primary)
        secondary = try colour(.secondary)
        metal = try colour(.metal)
        metalLight = try colour(.metalLight)
    }
}

extension TemplateSpec.Shape {
    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        zone = try record.decode(Zone.self, forKey: .zone)
        d = try record.decode(String.self, forKey: .d)
        fill = try record.decodeIfPresent(Ink.self, forKey: .fill) ?? .none
        stroke = try record.decodeIfPresent(Ink.self, forKey: .stroke) ?? .none
        strokeWidth = try record.decodeIfPresent(Double.self, forKey: .strokeWidth) ?? 0
        opacity = try record.decodeIfPresent(Double.self, forKey: .opacity) ?? 1
        guard (3...1200).contains(d.utf8.count), let first = d.first, "Mm".contains(first),
              d.utf8.allSatisfy({ "MmLlHhVvCcSsQqTtAaZz0123456789.,- \t\r\n".utf8.contains($0) }) else {
            throw DecodingError.dataCorruptedError(forKey: .d, in: record, debugDescription: "Not a plain path")
        }
    }
}

/// The built-in collection. It ships with the app, so designs show before sign-in and without a connection.
/// Showing a design gives no right to use it: the service checks the plan when it saves or prints one.
enum PremiumCollection {
    /// In the order of the web app's gallery.
    static let keys = ["imperial", "emerald", "noir", "burgundy", "plum", "azure", "terracotta", "minimal"]

    static func bundled() throws -> [TemplateSpec] {
        let all = try byKey()
        return keys.compactMap { all[$0] }
    }

    static func byKey() throws -> [String: TemplateSpec] {
        guard let url = Bundle.main.url(forResource: "premium-collection", withExtension: "json") else { throw APIError.decoding }
        return try JSONDecoder().decode([String: TemplateSpec].self, from: Data(contentsOf: url))
    }
}

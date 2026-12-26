import Foundation

/// One page among the designs. Without a spec it is the standard invoice, which every plan prints.
struct DesignChoice: Identifiable, Hashable, Sendable {
    let id: String
    let design: TemplateSpec?
    /// Changed by its owner or made for them, so it is in no collection.
    var isOwn = false

    var name: String { design?.name ?? String(localized: "Standard") }

    /// The owner's own designs, Standard and then the collection. `mine` lists what the owner uses and used,
    /// so a design that was just replaced can be chosen again.
    static func all(mine: [TemplateSpec?], collection: [TemplateSpec]) -> [DesignChoice] {
        var own: [TemplateSpec] = []
        for design in mine.compactMap({ $0 }) where !collection.contains(design) && !own.contains(design) { own.append(design) }
        return own.enumerated().map { DesignChoice(id: "own-\(own.count - $0.offset)", design: $0.element, isOwn: true) }
            + [DesignChoice(id: "standard", design: nil)]
            + collection.map { DesignChoice(id: $0.name, design: $0) }
    }
}

extension PremiumCollection {
    /// The designs ship with the app. Without them only Standard is offered.
    static let shown = (try? bundled()) ?? []
}

extension DraftStore {
    /// The collection in the colours of the person's logo, once there are any.
    var designs: [TemplateSpec] {
        let colours = premium ? profile.profile?.brandColours ?? [] : []
        return colours.isEmpty ? PremiumCollection.shown : PremiumCollection.shown.map { $0.branded(colours) }
    }
}

extension [DesignChoice] {
    /// Where a design stands in the row. One that isn't there counts as the first page.
    func place(of design: TemplateSpec?) -> Int { firstIndex { $0.design == design } ?? 0 }
}

/// What people can change about a design. Where things stand on the page never changes.
extension TemplateSpec {
    /// A pair that prints well: a dark colour for the bands and one for the lines.
    struct Pair: Identifiable, Sendable {
        let name, main, line: String
        var id: String { main }
    }

    static var pairs: [Pair] {
        [Pair(name: String(localized: "Navy and gold"), main: "#0F1F3D", line: "#B8893B"),
         Pair(name: String(localized: "Forest and brass"), main: "#0F3D2E", line: "#B48A3C"),
         Pair(name: String(localized: "Black and gold"), main: "#121212", line: "#C9A14A"),
         Pair(name: String(localized: "Burgundy and gold"), main: "#5A1222", line: "#C2A06A"),
         Pair(name: String(localized: "Plum and rose"), main: "#3E2650", line: "#D9A5B3"),
         Pair(name: String(localized: "Blue and silver"), main: "#0B2A4A", line: "#8A99AB"),
         Pair(name: String(localized: "Teal and amber"), main: "#0E4A52", line: "#E0A33E"),
         Pair(name: String(localized: "Clay and sand"), main: "#6E331A", line: "#D7AE84")]
    }

    /// A changed design gets a name of its own, so it is never mistaken for the one it started from.
    var ownName: String { name.hasPrefix("My ") ? name : "My \(name)".cut(to: 32).trimmed }

    /// The palette in the logo's own colours. Nil when the logo has none that print well.
    func logoPalette(_ colours: [String]) -> Palette? {
        // A blank palette shows whether the logo gives any colour at all.
        var blank = self
        (blank.palette.primary, blank.palette.metal) = (palette.paper, palette.paper)
        let own = branded(colours).palette, plain = blank.branded(colours).palette
        return own != palette || plain != blank.palette ? own : nil
    }

    /// How clearly a picture or the logo's outline shows behind the words.
    var strength: Double {
        switch backdrop {
        case Backdrop.none?: 0
        case .soft?: 0.5
        case nil: 1
        }
    }
}

extension TemplateSpec.Header: CaseIterable {
    static let allCases: [Self] = [.full, .angled, .arched, .none]
    var label: String {
        switch self {
        case .full: String(localized: "Straight")
        case .angled: String(localized: "Angled")
        case .arched: String(localized: "Curved")
        case .none: String(localized: "Open")
        }
    }
}

extension TemplateSpec.Ornament: CaseIterable {
    static let allCases: [Self] = [.none, .ribbon, .deco, .botanical, .geometric, .wave]
    var label: String {
        switch self {
        case .none: String(localized: "Plain")
        case .ribbon: String(localized: "Ribbon")
        case .deco: String(localized: "Art deco")
        case .botanical: String(localized: "Leaves")
        case .geometric: String(localized: "Geometric")
        case .wave: String(localized: "Waves")
        }
    }
}

extension TemplateSpec.Closing: CaseIterable {
    static let allCases: [Self] = [.business, .trust, .partnership, .choosing]
    /// Printed on the invoice, so it stays in the invoice's language.
    var words: String {
        switch self {
        case .business: "Thank you for your business"
        case .trust: "Thank you for your trust"
        case .partnership: "Thank you for your partnership"
        case .choosing: "Thank you for choosing us"
        }
    }
}

extension TemplateSpec.Typography.Display: CaseIterable {
    static let allCases: [Self] = [.cinzel, .playfair, .nunito]
    var label: String {
        switch self {
        case .cinzel: "Cinzel"
        case .playfair: "Playfair"
        case .nunito: "Nunito"
        }
    }
}

extension TemplateSpec.Palette {
    /// Two colours picked by hand. Words are printed on both, in the paper or the text colour, whichever reads better.
    /// A colour in between, where neither reads well, moves away from the middle until one does.
    func picked(main: String, line: String) -> (palette: Self, adjusted: Bool) {
        func lighter(_ band: String) -> String { HexColour.mix(band, toward: "#FFFFFF", 0.16) }
        func reads(_ band: String) -> Bool { HexColour.contrast(band, on(band)) >= 4.5 }
        var new = self
        new.primary = Self.nearest(main, toward: "#000000") { reads($0) && reads(lighter($0)) }
        new.secondary = lighter(new.primary)
        new.metal = Self.nearest(line, toward: "#FFFFFF", where: reads)
        new.metalLight = HexColour.mix(new.metal, toward: "#FFFFFF", 0.5)
        return (new, new.primary != main.uppercased() || new.metal != line.uppercased())
    }

    private static func nearest(_ colour: String, toward end: String, where reads: (String) -> Bool) -> String {
        for step in 0..<25 {
            let next = HexColour.mix(colour, toward: end, Double(step) / 25)
            if reads(next) { return next }
        }
        return end
    }

    /// The same colours to the eye, whatever the small letters in their codes.
    func looksLike(_ other: Self) -> Bool { primary == other.primary && metal == other.metal }
}

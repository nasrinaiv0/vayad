import Foundation

/// The artwork of the premium pages, in units of 210 by 297. The web app and the PDF draw the same file.
struct PremiumArt: Decodable, Sendable {
    /// One path and its colours. The colours are names from the design's palette.
    struct Layer: Decodable, Sendable {
        let path: [PathStep]
        let fill, stroke: String?
        let width, opacity: Double
        /// Stays inside the coloured corner.
        let clip: Bool

        private enum CodingKeys: String, CodingKey { case d, fill, stroke, width, opacity, clip }

        init(from decoder: any Decoder) throws {
            let record = try decoder.container(keyedBy: CodingKeys.self)
            path = SVGPath.steps(try record.decode(String.self, forKey: .d))
            fill = try record.decodeIfPresent(String.self, forKey: .fill)
            stroke = try record.decodeIfPresent(String.self, forKey: .stroke)
            width = try record.decodeIfPresent(Double.self, forKey: .width) ?? 0
            opacity = try record.decodeIfPresent(Double.self, forKey: .opacity) ?? 1
            clip = try record.decodeIfPresent(Bool.self, forKey: .clip) ?? false
        }
    }

    let width, header, footer, height: Double
    private let fields: [String: String]
    private let reversed, frame: String
    private let top, bottomOrnament: [String: [String: [Layer]]]
    private let bottom: [String: [Layer]]

    /// The whole band at the top, for a logo that needs a dark ground.
    var band: [PathStep] { SVGPath.steps(reversed) }
    var border: [PathStep] { SVGPath.steps(frame) }
    /// The coloured corner behind the title. Nil for a design without one.
    func corner(_ design: TemplateSpec) -> [PathStep]? { fields[design.header.rawValue].flatMap { $0.isEmpty ? nil : SVGPath.steps($0) } }
    func top(_ design: TemplateSpec) -> [Layer] { top[design.ornament.rawValue]?[design.header.rawValue] ?? [] }
    func bottom(_ design: TemplateSpec) -> [Layer] {
        (bottom[design.footer.rawValue] ?? []) + (bottomOrnament[design.ornament.rawValue]?[design.footer.rawValue] ?? [])
    }

    /// Nil only when the file is missing. The pages then show their words and colours without the artwork.
    static let bundled: PremiumArt? = Bundle.main.url(forResource: "premium-art", withExtension: "json")
        .flatMap { try? Data(contentsOf: $0) }.flatMap { try? JSONDecoder().decode(PremiumArt.self, from: $0) }
}

enum PathStep: Equatable, Sendable {
    case move(CGPoint), line(CGPoint), curve(CGPoint, CGPoint, CGPoint), close
}

/// Reads the path language of SVG. Quadratic curves and arcs become the cubic curves that SwiftUI draws.
struct SVGPath {
    /// The steps up to the first thing that makes no sense, like a browser does.
    static func steps(_ text: String) -> [PathStep] {
        var reader = SVGPath(text: Array(text.utf8))
        reader.read()
        return reader.steps
    }

    private let text: [UInt8]
    private var at = 0
    private var steps: [PathStep] = []
    private var here = CGPoint.zero
    private var start = CGPoint.zero
    /// The last control point, which S and T mirror.
    private var cubic: CGPoint?
    private var quadratic: CGPoint?

    private init(text: [UInt8]) { self.text = text }

    private mutating func read() {
        while let command = letter() {
            // The numbers can repeat without the letter. After M they are lines.
            var now = command
            if now | 32 == UInt8(ascii: "z") {
                steps.append(.close)
                (here, cubic, quadratic) = (start, nil, nil)
                continue
            }
            repeat {
                guard draw(now | 32, relative: now >= UInt8(ascii: "a")) else { return }
                // "l" comes right before "m".
                if now | 32 == UInt8(ascii: "m") { now -= 1 }
            } while numberFollows()
        }
    }

    private mutating func draw(_ command: UInt8, relative: Bool) -> Bool {
        let from = relative ? here : .zero
        var mirror: (cubic: CGPoint?, quadratic: CGPoint?) = (nil, nil)
        switch command {
        case UInt8(ascii: "m"):
            guard let to = point(from) else { return false }
            steps.append(.move(to))
            (here, start) = (to, to)
        case UInt8(ascii: "l"):
            guard let to = point(from) else { return false }
            line(to)
        case UInt8(ascii: "h"):
            guard let x = number() else { return false }
            line(CGPoint(x: from.x + x, y: here.y))
        case UInt8(ascii: "v"):
            guard let y = number() else { return false }
            line(CGPoint(x: here.x, y: from.y + y))
        case UInt8(ascii: "c"):
            guard let one = point(from), let two = point(from), let to = point(from) else { return false }
            curve(one, two, to)
            mirror.cubic = two
        case UInt8(ascii: "s"):
            guard let two = point(from), let to = point(from) else { return false }
            curve(mirrored(cubic), two, to)
            mirror.cubic = two
        case UInt8(ascii: "q"):
            guard let one = point(from), let to = point(from) else { return false }
            bend(one, to)
            mirror.quadratic = one
        case UInt8(ascii: "t"):
            guard let to = point(from) else { return false }
            let one = mirrored(quadratic)
            bend(one, to)
            mirror.quadratic = one
        case UInt8(ascii: "a"):
            guard let across = number(), let down = number(), let turn = number(), let large = flag(), let sweep = flag(), let to = point(from) else { return false }
            arc(abs(across), abs(down), turn, large, sweep, to)
        default: return false
        }
        (cubic, quadratic) = mirror
        return true
    }

    private func mirrored(_ control: CGPoint?) -> CGPoint {
        control.map { CGPoint(x: 2 * here.x - $0.x, y: 2 * here.y - $0.y) } ?? here
    }
    private mutating func line(_ to: CGPoint) {
        steps.append(.line(to))
        here = to
    }
    private mutating func curve(_ one: CGPoint, _ two: CGPoint, _ to: CGPoint) {
        steps.append(.curve(one, two, to))
        here = to
    }
    private mutating func bend(_ middle: CGPoint, _ to: CGPoint) {
        func toward(_ end: CGPoint) -> CGPoint { CGPoint(x: end.x + (middle.x - end.x) * 2 / 3, y: end.y + (middle.y - end.y) * 2 / 3) }
        curve(toward(here), toward(to), to)
    }

    /// SVG gives an arc by its two ends. This finds the middle and the angles, and draws a curve for each quarter.
    private mutating func arc(_ across: Double, _ down: Double, _ degrees: Double, _ large: Bool, _ sweep: Bool, _ to: CGPoint) {
        guard across > 0, down > 0 else { return line(to) }
        guard to != here else { return }
        let turn = degrees * .pi / 180, cosine = cos(turn), sine = sin(turn)
        let half = (x: (here.x - to.x) / 2, y: (here.y - to.y) / 2)
        let x = cosine * half.x + sine * half.y, y = cosine * half.y - sine * half.x
        // Radii too small for the distance grow until they reach.
        let grow = max(1, (x * x / (across * across) + y * y / (down * down)).squareRoot())
        let a = across * grow, b = down * grow
        let away = a * a * y * y + b * b * x * x
        let factor = max(0, a * a * b * b - away).squareRoot() / away.squareRoot() * (large == sweep ? -1 : 1)
        let middle = (x: factor * a * y / b, y: -factor * b * x / a)
        let centre = CGPoint(x: cosine * middle.x - sine * middle.y + (here.x + to.x) / 2, y: sine * middle.x + cosine * middle.y + (here.y + to.y) / 2)
        let first = atan2((y - middle.y) / b, (x - middle.x) / a)
        var angle = atan2((-y - middle.y) / b, (-x - middle.x) / a) - first
        if sweep, angle < 0 { angle += 2 * .pi }
        if !sweep, angle > 0 { angle -= 2 * .pi }

        let parts = max(1, Int((abs(angle) / (.pi / 2) - 1e-9).rounded(.up))), step = angle / Double(parts), reach = 4 / 3 * tan(step / 4)
        func place(_ u: Double, _ v: Double) -> CGPoint {
            CGPoint(x: centre.x + cosine * a * u - sine * b * v, y: centre.y + sine * a * u + cosine * b * v)
        }
        for part in 0..<parts {
            let from = first + Double(part) * step, until = from + step
            curve(place(cos(from) - reach * sin(from), sin(from) + reach * cos(from)),
                  place(cos(until) + reach * sin(until), sin(until) - reach * cos(until)),
                  part == parts - 1 ? to : place(cos(until), sin(until)))
        }
    }

    // MARK: Letters and numbers

    private mutating func skip() {
        while at < text.count, " ,\t\r\n".utf8.contains(text[at]) { at += 1 }
    }
    private mutating func letter() -> UInt8? {
        skip()
        guard at < text.count, (UInt8(ascii: "a")...UInt8(ascii: "z")).contains(text[at] | 32) else { return nil }
        at += 1
        return text[at - 1]
    }
    private mutating func numberFollows() -> Bool {
        skip()
        return at < text.count && "-+.0123456789".utf8.contains(text[at])
    }
    private mutating func number() -> Double? {
        guard numberFollows() else { return nil }
        let begin = at
        var dotted = false
        at += text[at] == UInt8(ascii: "-") || text[at] == UInt8(ascii: "+") ? 1 : 0
        // "1.5.5" is 1.5 and .5.
        while at < text.count, (48...57).contains(text[at]) || (text[at] == UInt8(ascii: ".") && !dotted) {
            dotted = dotted || text[at] == UInt8(ascii: ".")
            at += 1
        }
        return Double(String(decoding: text[begin..<at], as: UTF8.self))
    }
    /// One digit, which the next number can follow without a space.
    private mutating func flag() -> Bool? {
        guard numberFollows(), text[at] == 48 || text[at] == 49 else { return nil }
        at += 1
        return text[at - 1] == 49
    }
    private mutating func point(_ from: CGPoint) -> CGPoint? {
        guard let x = number(), let y = number() else { return nil }
        return CGPoint(x: from.x + x, y: from.y + y)
    }
}

import SwiftUI

/// A premium design with someone's words on it, at any size. The design changes colours, typefaces and artwork, never
/// where something stands. It shows what fits on one page; the finished PDF comes from the service.
struct DesignPage: View {
    let design: TemplateSpec
    let content: PaperContent
    /// The picture behind the page as a data address, or empty.
    var background = ""

    var body: some View {
        let mark = LogoMark.of(content.logo), picture = design.strength > 0 ? LogoMark.background(background) : nil
        let codes = content.ways.compactMap(\.code).reduce(into: [String: CGImage]()) { $0[$1] = QRPicture.of($1) }
        Canvas { context, size in
            DesignDrawing(design: design, content: content, mark: mark, picture: picture, codes: codes,
                          pen: PaperPen(context: context, unit: size.width / 100)).draw()
        }
        .aspectRatio(210 / 297, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

/// Draws the page from top to bottom. Every number is a hundredth of the page's width, as in premium.css and design_pdf.py.
private struct DesignDrawing {
    let design: TemplateSpec
    let content: PaperContent
    let mark: LogoMark?
    let picture: CGImage?
    /// The QR codes by their text.
    let codes: [String: CGImage]
    let pen: PaperPen

    private static let edge: CGFloat = 6.6, right: CGFloat = 93.4, height: CGFloat = 100 * 297 / 210
    /// The words end here. Below is the foot of the page.
    private static let bottom = height - 11.4

    private var palette: TemplateSpec.Palette { design.palette }
    private var ink: Color { Color(hex: palette.ink) }
    private var heading: Color { Color(hex: palette.heading) }
    private var rule: Color { Color(hex: palette.rule) }
    private var face: PaperFace { PaperFace(design.typography.display) }
    private var hasCorner: Bool { design.header != .none }
    private var isReversed: Bool { mark?.isLight == true }

    private func words(_ size: CGFloat, _ colour: Color? = nil, bold: Bool = false) -> PaperPen.Style {
        PaperPen.Style(size: size, face: bold ? .bold : .text, colour: colour ?? ink)
    }
    private func label(_ colour: Color? = nil, tracking: CGFloat = 0.08) -> PaperPen.Style {
        PaperPen.Style(size: 1.2, face: .bold, colour: colour ?? heading, tracking: tracking, capitals: design.typography.labels == .upper)
    }

    func draw() {
        pen.fill(Color(hex: palette.paper), x: 0, y: 0, width: 100, height: Self.height)
        if let picture { fill(picture) }
        DesignArt(design: design, mark: mark, isPlain: picture != nil, pen: pen).draw()
        head()
        let facts = facts(28)
        let foot = notes()
        items(facts + 3.2, until: foot - 2)
    }

    /// The picture fills the page from the top, like a cover.
    private func fill(_ picture: CGImage) {
        var behind = pen.context
        behind.opacity = design.strength
        let scale = max(100 / CGFloat(picture.width), Self.height / CGFloat(picture.height))
        let size = CGSize(width: CGFloat(picture.width) * scale, height: CGFloat(picture.height) * scale)
        behind.clip(to: Path(pen.rect(0, 0, 100, Self.height)))
        behind.draw(Image(decorative: picture, scale: 1), in: pen.rect((100 - size.width) / 2, 0, size.width, size.height))
    }

    // MARK: Logo, name and title

    private func head() {
        let middle: CGFloat = 100 * 52 / 420
        if let mark {
            var paper = pen.context
            // A logo saved on white takes the colour of the paper.
            if !isReversed { paper.blendMode = .multiply }
            let wide = CGFloat(mark.logo.width), high = CGFloat(mark.logo.height), scale = min(15 / wide, 13 / high)
            paper.draw(Image(decorative: mark.logo, scale: 1), in: pen.rect(Self.edge, middle - high * scale / 2, wide * scale, high * scale))
        }
        name(middle)
        title(middle)
    }

    private func name(_ middle: CGFloat) {
        let colour = isReversed ? Color(hex: palette.on(palette.primary)) : heading
        // Without a logo the name is the mark, so it is larger.
        let x: CGFloat = mark == nil ? Self.edge : 23.6, width: CGFloat = mark == nil ? 50.8 : 33.8
        var style = PaperPen.Style(size: nameSize, face: face, colour: colour, tracking: design.typography.tracking == .wide ? 0.08 : 0.02, capitals: true)
        let longest = content.seller.components(separatedBy: " ").max { $0.count < $1.count } ?? ""
        style = pen.fitted(longest, style, room: width)
        let tagline = words(1.35, colour, bold: true)
        let high = pen.height(content.seller, style, width: width), low = content.tagline.isEmpty ? 0 : 0.9 + pen.height(content.tagline, tagline, width: width)
        let top = middle - (high + low) / 2
        pen.write(content.seller, style, x: x, y: top, width: width)
        if low > 0 { pen.write(content.tagline, tagline, x: x, y: top + high + 0.9, width: width) }
    }

    private var nameSize: CGFloat {
        let steps: [(Int, CGFloat)] = mark == nil ? [(14, 4.6), (28, 3.8), (48, 3)] : [(14, 3.2), (28, 2.7), (48, 2.2)]
        return steps.first { content.seller.count <= $0.0 }?.1 ?? (mark == nil ? 2.4 : 1.9)
    }

    private func title(_ middle: CGFloat) {
        let ground = isReversed && hasCorner ? palette.secondary : palette.primary
        let colour = hasCorner || isReversed ? Color(hex: palette.on(ground)) : heading
        let room = CGFloat(InvoiceWords.titleRoom), title = InvoiceWords.lines(content.title)
        let usual = PaperPen.Style(size: CGFloat(title.size), face: face, colour: colour, tracking: 0.04, capitals: true)
        // Both lines keep one size, the one that the wider line needs.
        let style = title.lines.map { pen.fitted($0, usual, room: room) }.min { $0.size < $1.size } ?? usual
        let number = pen.fitted(content.number, words(1.8, colour, bold: true), room: room), line = style.size * 1.05
        let first = line * CGFloat(title.lines.count), second = content.number.isEmpty ? 0 : 0.4 + pen.height(content.number, number)
        var y = middle - (first + second) / 2
        for words in title.lines {
            // The lines stand as close as in the PDF, closer than the typeface asks for.
            pen.write(words, style, x: Self.right, y: y + (line - pen.height(words, style)) / 2, side: .trailing)
            y += line
        }
        if second > 0 { pen.write(content.number, number, x: Self.right, y: y + 0.4, side: .trailing) }
    }

    // MARK: From, bill to and details

    /// Returns where it ends.
    private func facts(_ top: CGFloat) -> CGFloat {
        max(party("From", content.seller, content.contact, x: Self.edge, top), party("Bill to", content.client, content.clientContact, x: 35.5, top), details(64.4, top))
    }

    private func party(_ title: String, _ name: String, _ lines: [String], x: CGFloat, _ top: CGFloat) -> CGFloat {
        let width: CGFloat = 26.1
        pen.fill(rule, x: x, y: top, width: width, height: 0.3)
        var y = top + 1.3
        y += pen.write(title, label(), x: x, y: y) + 0.4
        y += pen.write(name, PaperPen.Style(size: 1.9, face: face, colour: ink), x: x, y: y, width: width) + 0.3
        for line in lines { y += pen.write(line, words(1.38), x: x, y: y, width: width) }
        return y
    }

    private func details(_ x: CGFloat, _ top: CGFloat) -> CGFloat {
        pen.fill(rule, x: x, y: top, width: Self.right - x, height: 0.3)
        var y = top + 1.3
        y += pen.write("Details", label(), x: x, y: y) + 0.5
        var rows = [("Invoice date", content.issued), ("Due date", content.due)]
        if !content.terms.isEmpty, content.terms.count <= 40 { rows.append(("Terms", content.terms)) }
        if !content.reference.isEmpty { rows.append(("Reference", content.reference)) }
        for (name, value) in rows { y += field(name, value, x: x, right: Self.right, y: y) }
        return y
    }

    /// A name with its value at the other end of the line.
    private func field(_ name: String, _ value: String, x: CGFloat, right: CGFloat, y: CGFloat) -> CGFloat {
        let quiet = words(1.38), room = right - x - pen.measure(name, quiet).width - 1.6
        pen.write(name, quiet, x: x, y: y + 0.42)
        return pen.write(value, pen.fitted(value, words(1.5, bold: true), room: room), x: right, y: y + 0.35, side: .trailing) + 0.7
    }

    // MARK: Items

    private func items(_ top: CGFloat, until bottom: CGFloat) {
        var y = top + tableHead(top)
        let band = Color(hex: palette.metalLight).opacity(0.16), hair = ink.opacity(0.16), small = words(1.2, ink.opacity(0.8))
        // The total always shows. Items that would push it off the page are left out here.
        let limit = bottom - 2.6 - max(CGFloat(content.parts.count) * 2.75 + 7.5, waysHeight)
        for (index, line) in content.lines.enumerated() {
            let wide = pen.height(line.name, words(1.5, bold: true), width: 36.8), low = line.detail.isEmpty ? 0 : pen.height(line.detail, small, width: 36.8)
            let high = wide + low + 2.3
            guard index == 0 || y + high <= limit else { break }
            if design.table == .solid || design.table == .metal, index % 2 == 1 { pen.fill(band, x: Self.edge, y: y, width: 86.8, height: high) }
            pen.write(String(index + 1), words(1.5), x: 9.2, y: y + 1.15, side: .centre)
            pen.write(line.name, words(1.5, bold: true), x: 12.9, y: y + 1.15, width: 36.8)
            if low > 0 { pen.write(line.detail, small, x: 12.9, y: y + 1.15 + wide, width: 36.8) }
            for (value, right, room) in [(line.quantity, 58.5, 6.4), (line.price, 74.9, 14.2), (line.amount, 91.4, 14.2)] as [(String, CGFloat, CGFloat)] {
                pen.write(value, pen.fitted(value, words(1.5), room: room), x: right, y: y + 1.15, side: .trailing)
            }
            y += high
            pen.fill(hair, x: Self.edge, y: y - 0.12, width: 86.8, height: 0.12)
        }
        pay(y + 2.6)
        totals(y + 2.6)
    }

    private func tableHead(_ y: CGFloat) -> CGFloat {
        let isFilled = design.table == .solid || design.table == .metal
        let style = label(isFilled ? Color(hex: palette.on(palette.primary)) : heading, tracking: 0.06), high = pen.height("No.", style) + 2.3
        switch design.table {
        case .solid, .metal: pen.fill(Color(hex: palette.primary), x: Self.edge, y: y, width: 86.8, height: high)
        case .outline: pen.fill(rule, x: Self.edge, y: y, width: 86.8, height: 0.3)
        case .minimal: break
        }
        switch design.table {
        case .solid: break
        case .metal: pen.fill(Color(hex: palette.metal), x: Self.edge, y: y + high - 0.4, width: 86.8, height: 0.4)
        case .outline: pen.fill(rule, x: Self.edge, y: y + high - 0.3, width: 86.8, height: 0.3)
        case .minimal: pen.fill(ink, x: Self.edge, y: y + high - 0.2, width: 86.8, height: 0.2)
        }
        pen.write("No.", style, x: 9.2, y: y + 1.15, side: .centre)
        pen.write("Description", style, x: 12.9, y: y + 1.15)
        pen.write("Qty", style, x: 58.5, y: y + 1.15, side: .trailing)
        pen.write("Unit price", style, x: 74.9, y: y + 1.15, side: .trailing)
        pen.write(content.currency.isEmpty ? "Amount" : "Amount (\(content.currency))", style, x: 91.4, y: y + 1.15, side: .trailing)
        return high
    }

    // MARK: Total

    private func totals(_ top: CGFloat) {
        let x: CGFloat = 50.4, width: CGFloat = 43
        var y = top
        for part in content.parts { y += field(part.name, part.amount, x: x + 2, right: 91.4, y: y) }
        y += 1
        // The total is twice the size of an item's amount.
        let inset: CGFloat = design.totals == .ribbon ? 3.4 : 2
        let amount = pen.fitted(content.total, words(3, bold: true), room: width - inset - 15), high = pen.height("0", words(3, bold: true)) + 2.6
        let colour: Color
        switch design.totals {
        case .bar:
            pen.fill(Color(hex: palette.primary), x: x, y: y, width: width, height: high, corner: 0.8)
            colour = Color(hex: palette.on(palette.primary))
        case .ribbon:
            var ribbon = Path()
            ribbon.addLines([(x, y), (x + width, y), (x + width, y + high), (x, y + high), (x + 1.6, y + high / 2)].map { CGPoint(x: $0.0 * pen.unit, y: $0.1 * pen.unit) })
            ribbon.closeSubpath()
            pen.context.fill(ribbon, with: .color(Color(hex: palette.metal)))
            colour = Color(hex: palette.on(palette.metal))
        case .boxed:
            // Nothing runs under the amount.
            pen.fill(Color(hex: palette.paper), x: x, y: y, width: width, height: high)
            pen.frame(rule, x: x + 0.15, y: y + 0.15, width: width - 0.3, height: high - 0.3, line: 0.3)
            colour = heading
        }
        let name = words(1.4, colour, bold: true)
        pen.write("Total due", name, x: x + inset, y: y + (high - pen.height("Total due", name)) / 2)
        var shown = amount
        shown.colour = colour
        pen.write(content.total, shown, x: 91.4, y: y + (high - pen.height(content.total, shown)) / 2, side: .trailing)
    }

    // MARK: Payment

    /// QR codes in one column with their details beside them.
    private func pay(_ top: CGFloat) {
        let title = label()
        var y = top
        if !content.ways.isEmpty {
            let hasCodes = content.ways.contains { $0.code != nil }, x = Self.edge + (hasCodes ? 13 : 0), width = 40.8 - (hasCodes ? 13 : 0)
            for (index, way) in content.ways.enumerated() {
                var line = y
                if index == 0 { line += pen.write("Payment details", title, x: x, y: line) + 0.4 }
                line += pen.write(way.name, words(1.5, bold: true), x: x, y: line, width: width)
                if !way.details.isEmpty { line += pen.write(way.details, words(1.38), x: x, y: line, width: width) }
                if let code = way.code {
                    scan(code, x: Self.edge, y: y, side: 11)
                    line = max(line, y + 11)
                }
                y = line + 1.8
            }
        } else if content.isSample {
            pen.frame(heading, x: Self.edge, y: y, width: 13, height: 13, line: 0.2, dash: [0.6, 0.6])
            let small = words(1.3, heading, bold: true)
            pen.write("QR code", small, x: Self.edge + 6.5, y: y + (13 - pen.height("QR code", small)) / 2, side: .centre)
            pen.write("Your payment QR code", words(1.2, bold: true), x: Self.edge, y: y + 13.5)
            y += pen.write("Payment details", title, x: Self.edge + 15, y: y) + 0.4
            pen.write(content.payment, words(1.38), x: Self.edge + 15, y: y, width: 25)
        } else if !content.payment.isEmpty, isShortPayment {
            y += pen.write("Payment details", title, x: Self.edge, y: y) + 0.4
            pen.write(content.payment, words(1.38), x: Self.edge, y: y, width: 40.8)
        }
    }

    private var waysHeight: CGFloat {
        content.ways.reduce(0) { high, way in
            let details = way.details.isEmpty ? 0 : pen.height(way.details, words(1.38), width: 27.8)
            return high + max(way.code == nil ? 0 : 11, details + pen.height(way.name, words(1.5, bold: true), width: 27.8)) + 1.8
        }
    }

    private var isShortPayment: Bool { content.payment.split(separator: "\n").count <= 6 && content.payment.count <= 240 }

    private func scan(_ code: String, x: CGFloat, y: CGFloat, side: CGFloat) {
        guard let squares = codes[code] else { return }
        // Scanners need a light edge. The paper is one, a picture may not be.
        if picture != nil { pen.fill(.white, x: x - 0.8, y: y - 0.8, width: side + 1.6, height: side + 1.6) }
        pen.context.draw(Image(decorative: squares, scale: 1).interpolation(.none), in: pen.rect(x, y, side, side))
    }

    // MARK: Notes and closing line

    /// Stands on the foot of the page. Returns where it begins.
    private func notes() -> CGFloat {
        let body = words(1.38)
        var blocks: [(String, PaperPen.Style, CGFloat)] = []
        if !content.payment.isEmpty, !content.isSample, !content.ways.isEmpty || !isShortPayment {
            blocks += [("Payment details", label(), 0), (content.payment, body, 0.4)]
        }
        blocks.append(("Notes & terms", label(), blocks.isEmpty ? 0 : 1.6))
        blocks += (content.extras + [content.notes, content.policies]).filter { !$0.isEmpty }.map { ($0, body, 0.4) }
        blocks.append((content.terms.count > 40 ? content.terms : InvoiceWords.pay(content.terms), body, 0.4))
        let high = blocks.reduce(0) { $0 + pen.height($1.0, $1.1, width: 86.8) + $1.2 }
        // Long terms continue on the next page of the PDF. Here they stop above the foot.
        let top = max(Self.bottom - high, 80)
        var y = top
        for (text, style, space) in blocks where y < Self.bottom { y += pen.write(text, style, x: Self.edge, y: y + space, width: 86.8) + space }
        let closing = PaperPen.Style(size: 1.5, face: face, colour: design.footer == .line ? heading : Color(hex: palette.on(palette.primary)), tracking: 0.06)
        pen.write(design.closing.words, closing, x: 50, y: Self.height - 2.1 - pen.height("T", closing), side: .centre)
        return top
    }
}

/// Everything behind the words: the coloured corner, its ornament, the logo's faint lines and the foot of the page.
private struct DesignArt {
    let design: TemplateSpec
    let mark: LogoMark?
    /// A picture already fills the page, so the logo's lines stay away.
    let isPlain: Bool
    let pen: PaperPen

    /// Artwork behind words stays a hint. The PDF uses the same values.
    private static let watermark = 0.12, inCorner = 0.3, linesInCorner = 0.15, linesOnPaper = 0.09

    private var palette: TemplateSpec.Palette { design.palette }
    /// One unit of the artwork. The page is 210 wide.
    private var unit: CGFloat { pen.unit * 100 / 210 }

    private func colour(_ name: String?) -> Color? {
        switch name {
        case "primary"?: Color(hex: palette.primary)
        case "secondary"?: Color(hex: palette.secondary)
        case "metal"?: Color(hex: palette.metal)
        case "metal_light"?: Color(hex: palette.metalLight)
        case "paper"?: Color(hex: palette.paper)
        case "ink"?: Color(hex: palette.ink)
        default: nil
        }
    }

    func draw() {
        shapes(.watermark, CGRect(x: 46, y: 107, width: 118, height: 118), Self.watermark * design.strength)
        if !isPlain, design.strength > 0, !design.shapes.contains(where: { $0.zone == .watermark }) {
            engraving(CGRect(x: 59, y: 128, width: 92, height: 92), palette.primary, Self.linesOnPaper * design.strength, in: pen.context)
        }
        guard let art = PremiumArt.bundled else { return }
        let page = CGAffineTransform(scaleX: unit, y: unit)
        if design.layout == .frame { pen.context.stroke(Path(art.border, page), with: .color(Color(hex: palette.metal)), lineWidth: 0.5 * unit) }
        top(art, page)
        let foot = page.concatenating(CGAffineTransform(translationX: 0, y: (art.height - art.footer) * unit))
        layers(art.bottom(design), foot, clip: nil)
        shapes(.footer, CGRect(x: 0, y: art.height - 18, width: art.width, height: 18), Self.inCorner)
        shapes(.cornerBottomTrailing, CGRect(x: 150, y: art.height - 60, width: 60, height: 60), Self.watermark)
    }

    private func top(_ art: PremiumArt, _ page: CGAffineTransform) {
        let isReversed = mark?.isLight == true
        let corner = art.corner(design).map { Path($0, page) }, band = Path(art.band, page), clip = corner ?? band
        if isReversed { pen.context.fill(band, with: .color(Color(hex: palette.primary))) }
        if let corner { pen.context.fill(corner, with: .color(Color(hex: isReversed ? palette.secondary : palette.primary))) }
        shapes(.cornerTopLeading, CGRect(x: 0, y: 0, width: 60, height: 60), Self.watermark)
        shapes(.header, CGRect(x: 122, y: 0, width: 88, height: art.header), Self.inCorner, clip: corner)
        layers(art.top(design), page, clip: clip)

        // Without a coloured ground the title stands on clean paper: cut off there, the logo would leave a hard edge.
        guard corner != nil || isReversed else { return }
        let ground = isReversed && corner != nil ? palette.secondary : palette.primary
        var inside = pen.context
        inside.clip(to: clip)
        engraving(CGRect(x: 146, y: -4, width: 72, height: 72), palette.on(ground), Self.linesInCorner, in: inside)
    }

    private func layers(_ layers: [PremiumArt.Layer], _ place: CGAffineTransform, clip: Path?) {
        for layer in layers {
            var context = pen.context
            context.opacity = layer.opacity
            if layer.clip, let clip { context.clip(to: clip) }
            let path = Path(layer.path, place)
            if let fill = colour(layer.fill) { context.fill(path, with: .color(fill)) }
            if let stroke = colour(layer.stroke), layer.width > 0 { context.stroke(path, with: .color(stroke), lineWidth: layer.width * unit) }
        }
    }

    /// Shapes that Aries drew. Each stays inside its part of the page.
    private func shapes(_ zone: TemplateSpec.Shape.Zone, _ box: CGRect, _ strength: Double, clip: Path? = nil) {
        let own = design.shapes.filter { $0.zone == zone }
        guard !own.isEmpty, strength > 0 else { return }
        var context = pen.context
        let area = box.applying(CGAffineTransform(scaleX: unit, y: unit))
        context.clip(to: Path(area))
        if let clip { context.clip(to: clip) }
        let place = CGAffineTransform(translationX: area.minX, y: area.minY).scaledBy(x: area.width / 100, y: area.height / 100)
        for shape in own {
            context.opacity = shape.opacity * strength
            let path = Path(SVGPath.steps(shape.d), place)
            if let fill = colour(shape.fill.rawValue) { context.fill(path, with: .color(fill)) }
            // The PDF draws these lines in quarter millimetres, whatever the size of the part.
            if let stroke = colour(shape.stroke.rawValue), shape.strokeWidth > 0 {
                context.stroke(path, with: .color(stroke), lineWidth: shape.strokeWidth * 0.2646 * unit)
            }
        }
    }

    /// The logo's lines in one colour, as large as fits in the box.
    private func engraving(_ box: CGRect, _ hex: String, _ opacity: Double, in context: GraphicsContext) {
        guard let shape = mark?.lines else { return }
        var faint = context
        faint.opacity = opacity
        var image = faint.resolve(Image(decorative: shape, scale: 1).renderingMode(.template))
        image.shading = .color(Color(hex: hex))
        let scale = min(box.width / CGFloat(shape.width), box.height / CGFloat(shape.height))
        let size = CGSize(width: CGFloat(shape.width) * scale, height: CGFloat(shape.height) * scale)
        faint.draw(image, in: CGRect(x: (box.midX - size.width / 2) * unit, y: (box.midY - size.height / 2) * unit, width: size.width * unit, height: size.height * unit))
    }
}

import SwiftUI

/// Vayad's own paper, which every plan prints. It looks like the PDF from the service and shows what fits on one page.
struct StandardPage: View {
    let content: PaperContent

    var body: some View {
        let mark = LogoMark.of(content.logo)
        Canvas { context, size in
            StandardDrawing(content: content, mark: mark, pen: PaperPen(context: context, unit: size.width / 100)).draw()
        }
        .aspectRatio(210 / 297, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

private struct StandardDrawing {
    let content: PaperContent
    let mark: LogoMark?
    let pen: PaperPen

    private static let blue = Color(hex: "#174A8B"), pale = Color(hex: "#F0F3F7"), ink = Color(hex: "#182333"), height: CGFloat = 100 * 297 / 210
    private let edge: CGFloat = 8, width: CGFloat = 84
    /// The height of the line with the total.
    private static let grand: CGFloat = 6.9

    private func words(_ size: CGFloat = 1.75, _ colour: Color = StandardDrawing.ink) -> PaperPen.Style { PaperPen.Style(size: size, colour: colour) }

    func draw() {
        pen.fill(.white, x: 0, y: 0, width: 100, height: Self.height)
        var y: CGFloat = 8
        y += head(y) + 1
        y += pen.write(content.title, words(4.8, Self.blue), x: edge, y: y, width: width) + 2.4
        y = facts(y) + 3.4
        items(y)
    }

    /// The logo, or the name when there is none. Returns its height.
    private func head(_ top: CGFloat) -> CGFloat {
        guard let mark else { return pen.write(content.seller, pen.fitted(content.seller, words(3, Self.blue), room: width), x: edge, y: top) }
        let wide = CGFloat(mark.logo.width), high = CGFloat(mark.logo.height), scale = min(14.1 / wide, 7.4 / high)
        pen.context.draw(Image(decorative: mark.logo, scale: 1), in: pen.rect(edge, top, wide * scale, high * scale))
        return high * scale
    }

    private func facts(_ top: CGFloat) -> CGFloat {
        let half: CGFloat = 40, middle: CGFloat = 52
        let from = [content.seller] + content.contact, to = [content.client] + content.clientContact
        var rows = [(["FROM"], ["BILL TO"]), (from, to)]
        if !content.number.isEmpty || !content.reference.isEmpty {
            rows.append(([content.number.isEmpty ? "" : "Invoice number: " + content.number], [content.reference.isEmpty ? "" : "Reference: " + content.reference]))
        }
        rows.append((["Invoice date: " + content.issued], ["Due date: " + content.due]))
        func high(_ lines: [String]) -> CGFloat { lines.reduce(0) { $0 + pen.height($1, words(), width: half) } }
        let heights = rows.map { max(high($0.0), high($0.1)) + 2.6 }
        pen.fill(Self.pale, x: edge, y: top, width: width, height: heights.reduce(0, +))
        var y = top
        for (row, height) in zip(rows, heights) {
            for (lines, x) in [(row.0, edge + 1), (row.1, middle)] {
                var line = y + 1.3
                for text in lines { line += pen.write(text, words(), x: x, y: line, width: half) }
            }
            y += height
        }
        return y
    }

    private func items(_ top: CGFloat) {
        let right = edge + width - 1, head = words(1.75, .white), high: CGFloat = 5.4
        pen.fill(Self.blue, x: edge, y: top, width: width, height: high)
        let line = top + (high - pen.height("Qty", head)) / 2
        pen.write("Description", head, x: edge + 1, y: line)
        pen.write("Qty", head, x: 56, y: line, side: .trailing)
        pen.write("Unit price", head, x: 73, y: line, side: .trailing)
        pen.write("Amount", head, x: right, y: line, side: .trailing)
        var y = top + high
        // The total always shows. Items that would push it off the page are left out here.
        let limit = Self.height - 12 - CGFloat(content.parts.count) * 4.4 - Self.grand
        for (index, item) in content.lines.enumerated() {
            let tall = pen.height(item.name, words(), width: 40), low = item.detail.isEmpty ? 0 : pen.height(item.detail, words(1.5), width: 40)
            guard index == 0 || y + tall + low + 2.6 <= limit else { break }
            if index % 2 == 1 { pen.fill(Self.pale, x: edge, y: y, width: width, height: tall + low + 2.6) }
            pen.write(item.name, words(), x: edge + 1, y: y + 1.3, width: 40)
            if low > 0 { pen.write(item.detail, words(1.5), x: edge + 1, y: y + 1.3 + tall, width: 40) }
            for (value, end, room) in [(item.quantity, 56, 7), (item.price, 73, 15), (item.amount, right, 17)] as [(String, CGFloat, CGFloat)] {
                pen.write(value, pen.fitted(value, words(1.6), room: room), x: end, y: y + 1.3, side: .trailing)
            }
            y += tall + low + 2.6
        }
        y += 2
        for part in content.parts {
            pen.write(part.name, words(), x: edge + 1, y: y)
            pen.write(part.amount, words(), x: right, y: y, side: .trailing)
            y += 4.4
        }
        pen.fill(Self.blue, x: edge, y: y, width: width, height: Self.grand)
        pen.write("Total due", head, x: edge + 1, y: y + (Self.grand - pen.height("Total due", head)) / 2)
        // Twice the size of an item's amount, as on the designs.
        let total = pen.fitted(content.total, words(3, .white), room: 60)
        pen.write(content.total, total, x: right, y: y + (Self.grand - pen.height(content.total, total)) / 2, side: .trailing)
        sections(y + Self.grand)
    }

    /// Terms, notes and how to pay, as far as they fit on this page. The PDF continues on the next one.
    private func sections(_ top: CGFloat) {
        let payment = [PaymentMethod.text(content.ways), content.payment].filter { !$0.isEmpty }.joined(separator: "\n\n")
        let written = [("Terms", content.terms), ("Terms & policies", content.policies), ("Notes", content.notes), ("Payment instructions", payment)]
        var y = top
        for (title, text) in written where !text.isEmpty {
            let high = pen.height(title, words(1.5)) + pen.height(text, words(), width: width)
            guard y + 2.5 + high <= Self.height - 7 else { break }
            y += 2.5
            y += pen.write(title, words(1.5), x: edge, y: y)
            y += pen.write(text, words(), x: edge, y: y, width: width)
        }
    }
}

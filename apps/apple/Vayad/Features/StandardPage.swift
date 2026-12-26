import SwiftUI

/// Vayad's own paper, which every plan prints. It looks like the PDF from the service and shows what fits on one page.
struct StandardPage: View {
    let content: PaperContent

    var body: some View {
        Canvas { context, size in
            StandardDrawing(content: content, pen: PaperPen(context: context, unit: size.width / 100)).draw()
        }
        .aspectRatio(210 / 297, contentMode: .fit)
        .accessibilityHidden(true)
    }
}

private struct StandardDrawing {
    let content: PaperContent
    let pen: PaperPen

    private static let blue = Color(hex: "#174A8B"), pale = Color(hex: "#F0F3F7"), ink = Color(hex: "#182333"), height: CGFloat = 100 * 297 / 210
    private let edge: CGFloat = 8, width: CGFloat = 84

    private func words(_ size: CGFloat = 1.75, _ colour: Color = StandardDrawing.ink) -> PaperPen.Style { PaperPen.Style(size: size, colour: colour) }

    func draw() {
        pen.fill(.white, x: 0, y: 0, width: 100, height: Self.height)
        var y: CGFloat = 8
        let name = pen.fitted(content.seller, words(3, Self.blue), room: width)
        y += pen.write(content.seller, name, x: edge, y: y) + 1
        y += pen.write("INVOICE / DRAFT", words(4.8, Self.blue), x: edge, y: y)
        y += pen.write("PROVISIONAL | NOT A TAX INVOICE", words(1.55), x: edge, y: y) + 2.4
        y = facts(y) + 3.4
        items(y)
        pen.write("PROVISIONAL DRAFT - NOT A TAX INVOICE", words(1.4), x: edge, y: Self.height - 6)
    }

    private func facts(_ top: CGFloat) -> CGFloat {
        let half: CGFloat = 40, middle: CGFloat = 52
        let from = [content.seller] + content.contact, to = [content.client] + content.clientContact
        var rows = [(["FROM"], ["BILL TO"]), (from, to)]
        rows.append((["Issue date: " + content.issued], ["Due date: " + content.due]))
        if !content.number.isEmpty || !content.reference.isEmpty {
            rows.append(([content.number.isEmpty ? "" : "Draft: " + content.number], [content.reference.isEmpty ? "" : "Reference: " + content.reference]))
        }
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
        let limit = Self.height - 12 - CGFloat(content.parts.count) * 4.4 - high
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
        pen.fill(Self.blue, x: edge, y: y, width: width, height: high)
        pen.write("Draft total", head, x: edge + 1, y: y + (high - pen.height("0", head)) / 2)
        pen.write(content.total, head, x: right, y: y + (high - pen.height("0", head)) / 2, side: .trailing)
    }
}

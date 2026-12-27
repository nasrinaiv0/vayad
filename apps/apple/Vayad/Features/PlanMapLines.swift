import SwiftUI

/// Columns of one row. A step with branches takes the room of several, and all cards share one height.
struct ShareRow: Layout {
    let shares: [Int]

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.replacingUnspecifiedDimensions(by: CGSize(width: 320, height: 0)).width
        let heights = zip(subviews, widths(width)).map { $0.sizeThatFits(ProposedViewSize(width: $1, height: nil)).height }
        return CGSize(width: width, height: heights.max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        for (view, width) in zip(subviews, widths(bounds.width)) {
            view.place(at: CGPoint(x: x, y: bounds.minY), anchor: .topLeading, proposal: ProposedViewSize(width: width, height: bounds.height))
            x += width
        }
    }

    private func widths(_ width: CGFloat) -> [CGFloat] {
        let all = CGFloat(max(1, shares.reduce(0, +)))
        return shares.map { width * CGFloat($0) / all }
    }
}

/// Where each card stands, so the lines can meet it.
struct MapBoxes: PreferenceKey {
    static let defaultValue: [MapBox: Anchor<CGRect>] = [:]
    static func reduce(value: inout [MapBox: Anchor<CGRect>], nextValue: () -> [MapBox: Anchor<CGRect>]) {
        value.merge(nextValue()) { $1 }
    }
}

extension View {
    @ViewBuilder func mapBox(_ box: MapBox?) -> some View {
        if let box { anchorPreference(key: MapBoxes.self, value: .bounds) { [box: $0] } } else { self }
    }
}

/// The lines under the cards, and the light that follows them during a test.
struct MapLines: View {
    let shape: PlanShape
    let people: Int
    let boxes: [MapBox: CGRect]
    let light: MapRun
    let progress: Int
    @Environment(\.accessibilityDifferentiateWithoutColor) private var differs

    var body: some View {
        ZStack {
            ForEach(wires) { wire in WireLine(corners: wire.corners).stroke(Look.muted.opacity(0.5), lineWidth: 1.4) }
            ForEach(wires) { wire in
                WireLine(corners: wire.corners)
                    .trim(from: 0, to: light.isLit(wire.id, at: progress) ? 1 : 0)
                    .stroke(colour(wire.id.part), style: StrokeStyle(lineWidth: differs ? 3 : 2, lineCap: .round))
            }
        }
        // Lines can't bend with the cards, so they come back once the cards have almost arrived.
        .id(shape.steps.map(\.id))
        .transition(.asymmetric(insertion: .opacity.animation(.easeOut(duration: 0.2).delay(0.2)), removal: .identity))
        .environment(\.layoutDirection, .leftToRight)
        .allowsHitTesting(false).accessibilityHidden(true)
    }

    private var wires: [MapWire] {
        var wires = MapWire.all(shape.links(people: people, editable: true, answers: false), in: boxes)
        if let first = shape.dates.first, let last = shape.dates.last, let start = boxes[.addFirst], let end = boxes[.addDate],
           let left = boxes[.step(first.id)], let right = boxes[.step(last.id)] {
            wires.append(.shoulder(.init(part: .end, index: 100), plus: start, card: left))
            wires.append(.shoulder(.init(part: .end, index: 101), plus: end, card: right))
        }
        return wires
    }

    private func colour(_ part: MapLink.Part) -> Color {
        guard part == .outcomes || part == .afterPaid || part == .afterAnswer else { return Look.link }
        return light.route == .paid ? Look.paid : light.route == .review ? Look.due : Look.link
    }
}

/// A line through its corners, each one rounded.
private struct WireLine: Shape {
    let corners: [CGPoint]

    func path(in rect: CGRect) -> Path {
        var path = Path()
        guard let first = corners.first, let last = corners.last else { return path }
        path.move(to: first)
        for index in corners.indices.dropFirst().dropLast() {
            let corner = corners[index]
            let before = step(from: corner, to: corners[index - 1]), after = step(from: corner, to: corners[index + 1])
            path.addLine(to: before)
            path.addQuadCurve(to: after, control: corner)
        }
        path.addLine(to: last)
        return path
    }

    /// Up to seven points along the line from one corner to the next, and never past its middle.
    private func step(from corner: CGPoint, to next: CGPoint) -> CGPoint {
        let x = next.x - corner.x, y = next.y - corner.y, long = max(abs(x), abs(y))
        guard long > 0 else { return corner }
        let part = min(7, long / 2) / long
        return CGPoint(x: corner.x + x * part, y: corner.y + y * part)
    }
}

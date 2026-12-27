import SwiftUI

/// Tiles of one width in centred rows, for a few choices of the same kind.
struct CentredTiles: Layout {
    let narrowest: CGFloat
    let widest: CGFloat
    var gap: CGFloat = 8

    private struct Plan { let perRow: Int, side: CGFloat, heights: [CGFloat], width: CGFloat }

    private func plan(_ proposed: CGFloat?, _ tiles: Subviews) -> Plan {
        let full = CGFloat(tiles.count) * (widest + gap) - gap
        let room = min(proposed ?? full, full)
        let perRow = TileRows.perRow(tiles.count, fitting: Int((room + gap) / (narrowest + gap)))
        let side = max(0, min(widest, (room + gap) / CGFloat(perRow) - gap))
        let heights = stride(from: 0, to: tiles.count, by: perRow).map { start in
            tiles[start..<min(start + perRow, tiles.count)].map { $0.sizeThatFits(.init(width: side, height: nil)).height }.max() ?? 0
        }
        return Plan(perRow: perRow, side: side, heights: heights, width: CGFloat(perRow) * (side + gap) - gap)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let plan = plan(proposal.width, subviews)
        return CGSize(width: plan.width, height: plan.heights.reduce(0, +) + gap * CGFloat(plan.heights.count - 1))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let plan = plan(bounds.width, subviews)
        var top = bounds.minY
        for (row, height) in plan.heights.enumerated() {
            let start = row * plan.perRow, end = min(start + plan.perRow, subviews.count)
            var left = bounds.midX - (CGFloat(end - start) * (plan.side + gap) - gap) / 2
            for index in start..<end {
                subviews[index].place(at: CGPoint(x: left, y: top), proposal: .init(width: plan.side, height: height))
                left += plan.side + gap
            }
            top += height + gap
        }
    }
}

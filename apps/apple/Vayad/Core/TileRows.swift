import Foundation

/// How many tiles stand side by side. Rows are kept as even as they can be, so no tile is left alone under a full row.
enum TileRows {
    static func perRow(_ count: Int, fitting most: Int) -> Int {
        guard count > most, most > 1 else { return min(max(count, 1), max(most, 1)) }
        let rows = (count + most - 1) / most
        return (count + rows - 1) / rows
    }
}

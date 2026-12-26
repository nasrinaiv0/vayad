import Foundation

/// The way one tested invoice takes through the map. The light moves along the lines of a stop, fills its circles, and
/// only then goes on to the next stop.
struct MapRun: Hashable, Sendable {
    private struct Stop: Hashable, Sendable {
        var wires: Set<MapWire.ID> = []
        let boxes: Set<MapBox>
    }
    private let stops: [Stop]
    /// Where the invoice ends up. Nil while there is nothing to follow.
    let route: AutomationRule.Route?

    init() {
        stops = []
        route = nil
    }

    init(_ shape: PlanShape, _ rows: [AutomationForecast.Row], people: Int) {
        route = rows.first?.route
        /// The branch a step took, or nil when it didn't run.
        func taken(_ item: PlanShape.Item) -> Int? {
            guard let row = rows.first(where: { $0.id == item.index }), row.block == nil else { return nil }
            guard !item.branches.isEmpty else { return 0 }
            // The map leaves out a first check about answers, which has a place of its own.
            let hidden = item.step.clauses.count - item.step.ownClauses(shape.answer).count
            let clause = row.branch == "if" ? 0 : row.branch == "else" ? item.step.clauses.count : Int(row.branch.dropFirst("else-if-".count))
            return clause.map { max(0, $0 - hidden) }
        }
        func boxes(_ item: PlanShape.Item, _ branch: Int) -> Set<MapBox> { item.branches.isEmpty ? [.step(item.id)] : [.step(item.id), .branch(item.id, branch)] }
        func split(_ item: PlanShape.Item, _ branch: Int) -> Set<MapWire.ID> { item.branches.isEmpty ? [] : [.init(part: .split(item.id), index: branch)] }

        var stops = [Stop(boxes: [.folders])], dates = Stop(boxes: []), found: Set<MapBox> = [], leaving = Set<MapWire.ID>(), place = 0
        for (index, item) in shape.dates.enumerated() {
            if let branch = taken(item) {
                dates.wires.insert(.init(part: .dates, index: index))
                dates.wires.formUnion(split(item, branch))
                found.formUnion(boxes(item, branch))
                leaving.insert(.init(part: .people, index: place + branch))
            }
            place += item.width
        }
        if !found.isEmpty { stops.append(Stop(wires: dates.wires, boxes: found)) }
        let persons = 0..<people
        stops.append(Stop(wires: leaving.union(persons.map { .init(part: .people, index: $0, leaves: true) }), boxes: Set(persons.map(MapBox.person))))
        stops.append(Stop(wires: Set(persons.map { .init(part: .check, index: $0) }), boxes: [.check]))
        switch route {
        case .paid:
            stops.append(Stop(wires: [.init(part: .outcomes, index: 0)], boxes: [.paid]))
            if shape.thanks { stops.append(Stop(wires: [.init(part: .afterPaid, index: 0)], boxes: [.afterPaid])) }
        case .review:
            stops.append(Stop(wires: [.init(part: .outcomes, index: 1)], boxes: [.answered]))
            if shape.answer != nil { stops.append(Stop(wires: [.init(part: .afterAnswer, index: 0)], boxes: [.afterAnswer])) }
        case nil: break
        case .outstanding:
            var last = taken(shape.due)
            stops.append(Stop(wires: Set([.init(part: .outcomes, index: 2)]).union(split(shape.due, last ?? 0)), boxes: boxes(shape.due, last ?? 0)))
            for item in shape.after {
                guard let from = last, let branch = taken(item) else { break }
                stops.append(Stop(wires: split(item, branch).union([.init(part: .after(item.id), index: from)]), boxes: boxes(item, branch)))
                last = branch
            }
        }
        self.stops = route == nil ? [] : stops
    }

    /// Every stop has two halves: the light on its way, and the circle that fills.
    var length: Int { stops.count * 2 }
    func isLit(_ wire: MapWire.ID, at progress: Int) -> Bool { stops.enumerated().contains { $0.offset * 2 < progress && $0.element.wires.contains(wire) } }
    func isFull(_ box: MapBox, at progress: Int) -> Bool { stops.enumerated().contains { $0.offset * 2 + 1 < progress && $0.element.boxes.contains(box) } }
}

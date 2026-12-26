import Foundation

/// The map in three parts, as the owner drew it: the dates in a row, the card "Still due" for the day 30 step, and
/// every later step below it.
struct PlanShape: Hashable, Sendable {
    /// One way a step can go: a check that is true, or the last one when none is.
    struct Branch: Hashable, Sendable {
        let when: AutomationRule.Condition?
        let action: AutomationRule.Action
    }
    struct Item: Identifiable, Hashable, Sendable {
        let index: Int
        let id: Int
        let step: AutomationRule.Step
        let branches: [Branch]
        var width: Int { max(1, branches.count) }
        fileprivate var box: MapBox { .step(id) }
        /// Where the line leaves a step: from its branches when it has them.
        fileprivate var ends: [MapBox] { branches.isEmpty ? [box] : branches.indices.map { .branch(id, $0) } }
    }

    let dates: [Item]
    let due: Item
    let after: [Item]
    let answer: AutomationRule.Action?
    let thanks: Bool

    init(_ plan: PlanDraft) {
        let answer = plan.answer
        let items = zip(plan.keys, plan.rule.steps).enumerated().map { index, pair in
            let (key, step) = pair
            let branches = step.ownClauses(answer).map { Branch(when: $0.when, action: $0.then) } + [Branch(when: nil, action: step.otherwise)]
            return Item(index: index, id: key, step: step, branches: step.hasBranches(answer) ? branches : [])
        }
        // The service's plan keeps a check on day 30. A person's own plan can have any day last.
        let place = items.firstIndex { $0.step.profile_checkpoint == 30 || ($0.step.schedule.anchor == .due_date && $0.step.schedule.offset_days == 30) }
            ?? items.count - 1
        dates = Array(items[..<place])
        due = items[place]
        after = Array(items[(place + 1)...])
        self.answer = answer
        thanks = plan.rule.policy.acknowledge_payment
    }

    var steps: [Item] { dates + [due] + after }
    /// "Paid in full" and "Needs review" stand beside everything that follows "Still due".
    var lastWidth: Int { ([due] + after).map(\.width).max() ?? 1 }
    /// How many equal columns the widest row needs. A step with branches takes one for each.
    var columns: Int { max(3, dates.reduce(0) { $0 + $1.width }, 2 + lastWidth) }

    /// The lines of the map. The numbers are the parts of a test run, in the order its light travels. `answers` says
    /// whether something can follow "Paid in full" and "Needs review".
    func links(people: Int, editable: Bool, answers: Bool = true) -> [MapLink] {
        let persons = (0..<people).map(MapBox.person), chain = [due] + after
        var links = (dates + chain).filter { !$0.branches.isEmpty }.map { MapLink(.split($0.id), from: [$0.box], to: $0.ends) }
        if !dates.isEmpty { links.append(MapLink(.dates, from: [.folders], to: dates.map(\.box))) }
        links.append(MapLink(.people, from: dates.isEmpty ? [.folders] : dates.flatMap(\.ends), to: persons))
        links.append(MapLink(.check, from: persons, to: [.check]))
        links.append(MapLink(.outcomes, from: [.check], to: [.paid, .answered, due.box]))
        for (index, item) in after.enumerated() { links.append(MapLink(.after(item.id), from: chain[index].ends, to: [item.box])) }
        if thanks || (editable && answers) { links.append(MapLink(.afterPaid, from: [.paid], to: [.afterPaid])) }
        if answer != nil || (editable && answers) { links.append(MapLink(.afterAnswer, from: [.answered], to: [.afterAnswer])) }
        if editable, let last = chain.last { links.append(MapLink(.end, from: last.ends, to: [.addLast])) }
        return links
    }
}

/// A part of the map that a line starts or ends at.
enum MapBox: Hashable, Sendable {
    case folders, check, paid, answered, afterPaid, afterAnswer, addFirst, addDate, addLast
    case step(Int), branch(Int, Int), person(Int)
}

/// A row of boxes and the row it leads to. Two rows of several boxes meet in one line in between.
struct MapLink: Hashable, Sendable {
    enum Part: Hashable, Sendable { case split(Int), dates, people, check, outcomes, after(Int), afterPaid, afterAnswer, end }
    let part: Part
    let from, to: [MapBox]
    init(_ part: Part, from: [MapBox], to: [MapBox]) { self.part = part; self.from = from; self.to = to }
}

/// One line of the map as the corners it goes through. The view rounds them.
struct MapWire: Identifiable, Hashable, Sendable {
    struct ID: Hashable, Sendable {
        let part: MapLink.Part
        /// Which box of its row the line belongs to.
        let index: Int
        /// The half that leaves the middle line of two wide rows.
        var leaves = false
    }
    let id: ID
    let corners: [CGPoint]

    /// Where the lines run. The boxes come from the page, so larger text or a longer name moves the lines with it.
    static func all(_ links: [MapLink], in boxes: [MapBox: CGRect]) -> [MapWire] {
        links.flatMap { wires($0, boxes) }
    }

    /// From a plus beside a row, along the row's line and down into its first or last box.
    static func shoulder(_ id: ID, plus: CGRect, card: CGRect) -> MapWire {
        let top = CGPoint(x: card.midX, y: card.minY)
        return MapWire(id: id, corners: [CGPoint(x: plus.midX, y: plus.midY), CGPoint(x: top.x, y: plus.midY), top])
    }

    private static func wires(_ link: MapLink, _ boxes: [MapBox: CGRect]) -> [MapWire] {
        let above = link.from.compactMap { boxes[$0] }, below = link.to.compactMap { boxes[$0] }
        guard !above.isEmpty, !below.isEmpty else { return [] }
        let start = above.map(\.maxY).max() ?? 0, end = below.map(\.minY).min() ?? 0, middle = (start + end) / 2
        func wire(_ index: Int, _ corners: [CGPoint], leaves: Bool = false) -> MapWire {
            MapWire(id: ID(part: link.part, index: index, leaves: leaves), corners: corners)
        }
        let bottoms = above.map { CGPoint(x: $0.midX, y: $0.maxY) }, tops = below.map { CGPoint(x: $0.midX, y: $0.minY) }
        if bottoms.count == 1 { return tops.enumerated().map { wire($0, elbow(bottoms[0], near($1, bottoms[0]), middle)) } }
        if tops.count == 1 { return bottoms.enumerated().map { wire($0, elbow(near($1, tops[0]), tops[0], middle)) } }
        let spread = (above + below).map(\.midX)
        let trunk = CGPoint(x: ((spread.min() ?? 0) + (spread.max() ?? 0)) / 2, y: middle)
        return bottoms.enumerated().map { wire($0, elbow(near($1, trunk), trunk, (start + middle) / 2)) }
            + tops.enumerated().map { wire($0, elbow(trunk, near($1, trunk), (middle + end) / 2), leaves: true) }
    }

    /// A box that stands a point beside its line keeps the line straight.
    private static func near(_ point: CGPoint, _ line: CGPoint) -> CGPoint {
        abs(point.x - line.x) < 2 ? CGPoint(x: line.x, y: point.y) : point
    }

    /// Down, across and down again.
    private static func elbow(_ from: CGPoint, _ to: CGPoint, _ bus: CGFloat) -> [CGPoint] {
        abs(to.x - from.x) < 1 ? [from, CGPoint(x: from.x, y: to.y)] : [from, CGPoint(x: from.x, y: bus), CGPoint(x: to.x, y: bus), to]
    }
}

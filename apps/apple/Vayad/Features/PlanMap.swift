import SwiftUI

/// The whole plan as a map: the invoices, the days, who, the check and what follows. A plus adds a reminder at its
/// place, and a tap on a card changes it. The light shows the way of the invoice being tested.
struct PlanMap: View {
    let studio: PlanStudio
    /// Goes up when the person asks for the test run again.
    let replay: Int
    let open: (PlanSheet) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @ScaledMetric(relativeTo: .caption) private var narrowest: CGFloat = 78
    @State private var room: CGFloat = 0
    @State private var size = CGSize.zero
    @State private var zoom: CGFloat = 1
    @State private var pinchedFrom: CGFloat?
    @State private var progress = 0
    /// The test whose light has already travelled.
    @State private var shown: Trip?

    private struct Trip: Equatable {
        let run: MapRun
        let replay: Int
    }
    private static let sides: CGFloat = 15

    var body: some View {
        let plan = studio.plan, shape = PlanShape(plan), people = PlanPeople.cards(studio)
        let light = MapRun(shape, studio.test.rows(plan), people: people)
        VStack(spacing: 10) {
            ScrollView(.horizontal) {
                map(shape, light, people)
                    .frame(width: width(shape, people))
                    .fixedSize(horizontal: false, vertical: true)
                    .onGeometryChange(for: CGSize.self) { $0.size } action: { size = $0 }
                    .scaleEffect(zoom, anchor: .topLeading)
                    .frame(width: zoom == 1 ? nil : size.width * zoom, height: zoom == 1 ? nil : size.height * zoom, alignment: .topLeading)
                    .frame(minWidth: room)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize, axes: .horizontal)
            .simultaneousGesture(pinch)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { room = $0 }
            if width(shape, people) > room + 1 || zoom != 1 { zoomButtons(width(shape, people)) }
        }
        .task(id: Trip(run: light, replay: replay)) { await travel(light) }
    }

    private func width(_ shape: PlanShape, _ people: Int) -> CGFloat {
        let columns = CGFloat(max(shape.columns, people))
        return max(columns * narrowest + 2 * Self.sides, min(room, columns * 158))
    }

    // MARK: The light

    private func travel(_ light: MapRun) async {
        let trip = Trip(run: light, replay: replay)
        // Coming back to the page shows the result. It doesn't play the test again.
        guard light.length > 0, !reduceMotion, shown != trip else {
            progress = light.length
            if light.length > 0 { shown = trip }
            return
        }
        progress = 0
        while progress < light.length {
            // The first circle is there from the start, so the light has no way to go before it.
            let moving = progress % 2 == 0
            withAnimation(moving ? .easeInOut(duration: 0.5) : .easeOut(duration: 0.35)) { progress += 1 }
            do { try await Task.sleep(for: .milliseconds(moving ? (progress == 1 ? 60 : 500) : 420)) } catch { return }
        }
        shown = trip
    }

    // MARK: Zoom

    private var pinch: some Gesture {
        MagnifyGesture()
            .onChanged { value in
                let start = pinchedFrom ?? zoom
                pinchedFrom = start
                zoom = clamp(start * value.magnification)
            }
            .onEnded { _ in pinchedFrom = nil }
    }

    private func clamp(_ value: CGFloat) -> CGFloat { min(1.6, max(0.4, value)) }

    private func zoomButtons(_ whole: CGFloat) -> some View {
        let fit: CGFloat = whole <= room ? 1 : max(0.4, (room / whole * 100).rounded(.down) / 100)
        return HStack(spacing: 0) {
            IconButton("Zoom out", icon: .minus) { zoomTo(zoom - 0.2) }
            if zoom == fit && zoom != 1 { IconButton("Actual size", icon: .expand) { zoomTo(1) } }
            else { IconButton("Fit", icon: .expand) { zoomTo(fit) } }
            IconButton("Zoom in", icon: .plus) { zoomTo(zoom + 0.2) }
        }
        .background(Look.surface, in: Capsule())
        .accessibilityElement(children: .contain).accessibilityLabel("Zoom")
    }

    private func zoomTo(_ value: CGFloat) {
        withAnimation(reduceMotion ? nil : .spring(duration: 0.3)) { zoom = clamp(value) }
    }

    // MARK: The map

    private func map(_ shape: PlanShape, _ light: MapRun, _ people: Int) -> some View {
        VStack(spacing: 0) {
            MapBar("Unpaid invoices", icon: .folder, full: full(.folders, light)) { open(.invoices) }
                .mapBox(.folders)
            dates(shape, light).padding(.top, 42)
            PlanPeople(studio: studio, full: { full(.person($0), light) }) { open(.clients) }.padding(.top, 42)
            MapBar("Check payment & replies", icon: .branch, full: full(.check, light)) { open(.info(.check)) }
                .mapBox(.check).padding(.top, 24)
            PlanOutcomes(shape: shape, route: light.route, full: { full($0, light) }, open: open, add: studio.add) { studio.run($0, on: $1) }
                .padding(.top, 28)
        }
        .padding(.horizontal, Self.sides)
        .backgroundPreferenceValue(MapBoxes.self) { anchors in
            GeometryReader { space in
                MapLines(shape: shape, people: people, boxes: anchors.mapValues { space[$0] }, light: light, progress: progress)
            }
        }
        .animation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.1), value: studio.plan.keys)
        .accessibilityElement(children: .contain).accessibilityLabel("Reminder plan")
    }

    private func full(_ box: MapBox, _ light: MapRun) -> Bool { light.isFull(box, at: progress) }

    @ViewBuilder private func dates(_ shape: PlanShape, _ light: MapRun) -> some View {
        if shape.dates.isEmpty {
            MapPlus("Add a reminder before “\(shape.due.step.schedule.short)”") { studio.add(at: 0) }
        } else {
            ShareRow(shares: shape.dates.map(\.width)) {
                ForEach(shape.dates) { item in
                    StepCard(item: item, full: full(.step(item.id), light), open: open) { studio.run($0, on: $1) }
                        .overlay(alignment: .topLeading) { plus(before: item, in: shape) }
                        .overlay(alignment: .topTrailing) {
                            if item.id == shape.dates.last?.id {
                                MapPlus("Add a reminder after “\(item.step.schedule.short)”", box: .addDate) { studio.add(at: shape.due.index) }.offset(x: 22, y: -43)
                            }
                        }
                }
            }
        }
    }

    private func plus(before item: PlanShape.Item, in shape: PlanShape) -> some View {
        let first = item.id == shape.dates.first?.id
        return MapPlus("Add a reminder before “\(item.step.schedule.short)”", box: first ? .addFirst : nil) { studio.add(at: item.index) }
            .offset(x: -22, y: -43)
    }
}

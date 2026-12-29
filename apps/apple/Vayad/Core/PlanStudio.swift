import Foundation
import Observation

/// The reminders a person plans for their own clients: every change with its way back. The plan stays on this device,
/// for this account. Nothing here starts or sends anything.
@MainActor @Observable final class PlanStudio {
    enum Command: CaseIterable, Sendable { case earlier, later, copy, remove }
    /// What the last change did, or why it wasn't possible.
    enum Note: Equatable, Sendable {
        case changed(PlanStarter.Kind), added, copied, earlier, later, removed, refused(PlanDraft.Problem)
        var canUndo: Bool { if case .refused = self { false } else { true } }
    }

    private(set) var now: OwnPlan
    private(set) var note: Note?
    /// False when this device couldn't keep the plan.
    private(set) var isKept = true
    /// The names of the chosen clients, as far as they are known.
    private(set) var names: [UUID: String] = [:]
    /// Words of a reminder from a sheet that was closed without saving, by the reminder's number. They come back when
    /// its sheet opens again.
    private(set) var unsavedWords: [Int: String] = [:]
    private var past: [OwnPlan] = []
    private var future: [OwnPlan] = []
    /// The made-up invoice that shows the way through the map.
    var test = PlanTest.unpaid
    var testDue = Date().addingTimeInterval(14 * 86_400)
    @ObservationIgnored private let owner: UUID
    @ObservationIgnored private let disk: DraftDisk

    init(owner: UUID, disk: DraftDisk = .standard) {
        self.owner = owner
        self.disk = disk
        now = disk.plan(owner)?.plan ?? .first
    }

    @ObservationIgnored private static var kept: PlanStudio?
    @ObservationIgnored private var ended = false

    /// The plan of this account. Another account starts with its own.
    static func open(for owner: UUID, disk: DraftDisk = .standard) -> PlanStudio {
        if let kept, kept.owner == owner { return kept }
        let studio = PlanStudio(owner: owner, disk: disk)
        kept = studio
        return studio
    }
    /// Signing out erases the plan on the device. This one goes with it.
    static func forget(for person: UUID? = nil) {
        guard person == nil || kept?.owner == person else { return }
        kept?.ended = true
        kept = nil
    }

    var plan: PlanDraft { now.plan }
    var people: OwnPlan.People { now.people }

    // MARK: Changes

    var canUndo: Bool { !past.isEmpty }
    var canRedo: Bool { !future.isEmpty }

    private func change(_ next: OwnPlan) {
        guard next != now else { return }
        past = past.suffix(49) + [now]
        future = []
        note = nil
        put(next)
    }

    /// The device keeps every step of the way, so closing the app loses nothing.
    private func put(_ next: OwnPlan) {
        guard !ended else { return }
        now = next
        do {
            try disk.write(SavedPlan(next), owner: owner)
            isKept = true
        } catch { isKept = false }
    }

    /// Takes a change over, or says why it isn't possible. The answer is whether it was.
    @discardableResult func apply(_ outcome: PlanDraft.Outcome, _ words: Note? = nil) -> Bool {
        switch outcome {
        case .failure(let problem):
            note = .refused(problem)
            return false
        case .success(let done):
            change(OwnPlan(plan: done.plan, people: people))
            note = words
            return true
        }
    }

    /// Nil lets them go: they were saved, or they are the saved words again.
    func keep(unsaved words: String?, for key: Int) { unsavedWords[key] = words }

    func run(_ command: Command, on key: Int) {
        guard let index = plan.index(of: key) else { return }
        unsavedWords[key] = nil
        switch command {
        case .earlier: apply(plan.moving(index, by: -1), .earlier)
        case .later: apply(plan.moving(index, by: 1), .later)
        case .copy: apply(plan.copying(index), .copied)
        case .remove: apply(plan.removing(index), .removed)
        }
    }

    /// One more reminder between two others. It uses the app that all the others use.
    func add(at place: Int) {
        let app = plan.onlyApp ?? .email
        apply(plan.inserting(.reminder, at: place).map { change in
            var change = change
            if let index = change.key.flatMap(change.plan.index) {
                change.plan.rule.steps[index] = PlanDraft.reminder(on: change.plan.rule.steps[index].schedule.offset_days, in: app)
            }
            return change
        }, .added)
    }

    func use(_ flow: PlanStarter.Kind) {
        change(OwnPlan(plan: plan.using(flow), people: people))
        note = .changed(flow)
    }

    func choose(_ people: OwnPlan.People, names known: [UUID: String] = [:]) {
        names.merge(known) { $1 }
        change(OwnPlan(plan: plan, people: people))
    }

    func undo() {
        guard let last = past.popLast() else { return }
        future.insert(now, at: 0)
        note = nil
        put(last)
    }

    func redo() {
        guard !future.isEmpty else { return }
        past.append(now)
        note = nil
        put(future.removeFirst())
    }

    func dismissNote() { note = nil }

    // MARK: Who it is for

    /// A client who was deleted since leaves the plan by itself, so nobody has to clear them away.
    func readNames(_ service: AccountService, _ grant: AccountService.Grant) async {
        guard case .chosen(let asked) = people, asked.contains(where: { names[$0] == nil }),
              let found = try? await service.cards(asked, grant: grant), !Task.isCancelled else { return }
        names.merge(found.map { ($0.id, $0.name) }) { $1 }
        let gone = Set(asked).subtracting(found.map(\.id))
        guard !gone.isEmpty, case .chosen(let chosen) = people else { return }
        put(OwnPlan(plan: plan, people: .chosen(chosen.filter { !gone.contains($0) })))
    }

    /// Up to three clients that the map shows, and how many more there are.
    var shown: (clients: [PlanGuest], more: Int) {
        guard case .chosen(let ids) = people else { return ([], 0) }
        return (ids.prefix(3).map { PlanGuest(id: $0, name: names[$0] ?? String(localized: "Client")) }, max(0, ids.count - 3))
    }

    /// The clients in a few words, for the list.
    var peopleWords: String {
        guard case .chosen(let ids) = people else { return String(localized: "All my clients") }
        let known = ids.compactMap { names[$0] }
        switch ids.count {
        case 0: return String(localized: "Not chosen yet")
        case 1: return known.first ?? String(localized: "1 client")
        case 2 where known.count == 2: return String(localized: "\(known[0]) and \(known[1])")
        case let count: return known.first.map { String(localized: "\($0) and \(count - 1) more") } ?? String(localized: "\(count) clients")
        }
    }
}

/// A client on the map.
struct PlanGuest: Identifiable, Hashable, Sendable {
    let id: UUID
    let name: String
}

/// What the made-up invoice of a test looks like. It starts and sends nothing.
enum PlanTest: CaseIterable, Hashable, Sendable {
    case unpaid, partial, paid, reply

    var route: AutomationRule.Route {
        switch self {
        case .unpaid, .partial: .outstanding
        case .paid: .paid
        case .reply: .review
        }
    }

    func rows(_ plan: PlanDraft) -> [AutomationForecast.Row] {
        plan.rule.steps.enumerated().map { index, step in
            .init(id: index, name: step.name, date: .distantPast, note: "", branch: "if", action: .reminder, route: route, block: nil)
        }
    }
}

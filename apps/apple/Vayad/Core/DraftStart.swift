import Foundation

/// Another invoice for the editor.
enum DraftStart: Hashable {
    case blank
    case client(DraftClient)
    case saved(UUID)
    case prices(SavedDraft)
    case copy(UUID)

    var opensSaved: Bool {
        switch self {
        case .saved, .prices: true
        case .blank, .client, .copy: false
        }
    }
}

extension DraftStore {
    /// Another invoice may only take the place of the open one when nothing gets lost, so that one is saved in the
    /// account first. False when it can't be saved: then the person is asked.
    func makesRoom() async -> Bool {
        // The editor may have started to save it when it closed.
        while cloud == .saving, !ended, !Task.isCancelled { try? await Task.sleep(for: .milliseconds(50)) }
        if !isSafeToReplace { await autosave() }
        return isSafeToReplace
    }

    /// Puts another invoice in the place of the open one.
    func start(_ next: DraftStart) async throws {
        switch next {
        case .blank: startBlank()
        case .client(let client): fill(client: client.name, email: client.email, design: client.design)
        case .saved(let id): try await open(id)
        case .prices(let saved): openPrices(saved)
        case .copy(let id): try await duplicate(id)
        }
    }

    /// Goes on with a copy of the open invoice. The copy takes its place, so the invoice itself is saved first. False
    /// leaves everything as it was, and `cloud` says why.
    func duplicateSaved() async -> Bool {
        guard await save() else { return false }
        duplicate()
        return true
    }
}

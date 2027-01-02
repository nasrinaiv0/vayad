import Foundation

/// Check filenames only. An unreadable directory is not evidence of a clean logout.
enum DeviceFiles: Equatable {
    case empty, owned, locked

    static func check(_ folder: URL, owned: [URL]) -> Self {
        do {
            let files = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil,
                                                                    options: .skipsHiddenFiles)
            guard !files.isEmpty else { return .empty }
            let allowed = Set(owned.map(\.lastPathComponent))
            return files.allSatisfy { allowed.contains($0.lastPathComponent) } ? .owned : .locked
        } catch let error as CocoaError where error.code == .fileReadNoSuchFile || error.code == .fileNoSuchFile {
            return .empty
        } catch {
            return .locked
        }
    }
}

/// The open invoice as this device keeps it, so nothing typed is lost when the app closes.
struct DeviceDraft: Codable, Equatable, Sendable {
    /// Nil when nothing is typed.
    var form: DraftForm?
    /// The revision it was opened from, with everything this app doesn't know.
    var opened: DraftContent?
    var saved: SavedLink?
    /// A save that went out without an answer yet. The same one goes out again.
    var pending: PendingDraft?
    /// Free keeps the name and logo here. Premium has them in the business profile.
    var name = ""
    var logo: Data?
    /// The next invoice counts on from this number and starts with this title.
    var lastNumber: String?
    var title: String?

    static let empty = DeviceDraft()
}

/// Small files for each account, on this device only. iOS encrypts them while the device is locked, and
/// they stay out of backups. Logging out erases them, and so does someone else who signs in.
struct DraftDisk: Sendable {
    private let folder: URL
    static let standard = DraftDisk(folder: (FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        ?? FileManager.default.temporaryDirectory).appending(path: "Drafts"))

    init(folder: URL) { self.folder = folder }

    private func file(_ owner: UUID) -> URL { folder.appending(path: owner.uuidString.lowercased() + ".json") }

    func read(_ owner: UUID) -> DeviceDraft? {
        guard let data = try? Data(contentsOf: file(owner)) else { return nil }
        return try? JSONDecoder().decode(DeviceDraft.self, from: data)
    }

    func write(_ draft: DeviceDraft, owner: UUID) throws {
        guard draft != .empty else { return try erase(owner) }
        try put(draft, in: file(owner))
    }

    private func put(_ value: some Encodable, in file: URL) throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #if canImport(Darwin)
        let options: Data.WritingOptions = [.atomic, .completeFileProtection]
        #else
        let options: Data.WritingOptions = .atomic
        #endif
        let encoder = JSONEncoder()
        encoder.outputFormatting = .withoutEscapingSlashes
        try encoder.encode(value).write(to: file, options: options)
        #if canImport(Darwin)
        var written = file, values = URLResourceValues()
        values.isExcludedFromBackup = true
        try written.setResourceValues(values)
        #endif
    }

    func erase(_ owner: UUID) throws {
        guard FileManager.default.fileExists(atPath: file(owner).path) else { return }
        try FileManager.default.removeItem(at: file(owner))
    }

    // MARK: The reminder plan of the same account, in a file of its own

    private func planFile(_ owner: UUID) -> URL { folder.appending(path: owner.uuidString.lowercased() + "-reminders.json") }

    func plan(_ owner: UUID) -> SavedPlan? {
        guard let data = try? Data(contentsOf: planFile(owner)) else { return nil }
        return try? JSONDecoder().decode(SavedPlan.self, from: data)
    }
    func write(_ plan: SavedPlan, owner: UUID) throws { try put(plan, in: planFile(owner)) }

    func erasePlan(_ owner: UUID) throws {
        guard FileManager.default.fileExists(atPath: planFile(owner).path) else { return }
        try FileManager.default.removeItem(at: planFile(owner))
    }

    /// There is a file, also while nobody has opened the account yet.
    var holdsSomething: Bool { (try? FileManager.default.contentsOfDirectory(atPath: folder.path).isEmpty) == false }

    func files(for owner: UUID) -> DeviceFiles {
        DeviceFiles.check(folder, owned: [file(owner), planFile(owner)])
    }

    /// Someone wrote an invoice here, also while nobody has opened the account yet.
    var holdsInvoice: Bool {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        return files.contains { file in
            (try? Data(contentsOf: file)).flatMap { try? JSONDecoder().decode(DeviceDraft.self, from: $0) }?.form != nil
        }
    }

    /// One person is signed in at a time. Whatever someone else left behind goes.
    func eraseAll(except owner: UUID? = nil) {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        let kept = owner.map { [file($0), planFile($0)].map(\.lastPathComponent) } ?? []
        for left in files where !kept.contains(left.lastPathComponent) {
            try? FileManager.default.removeItem(at: left)
        }
    }
}

import Foundation

/// The chats of one account, on this device only: up to 20 chats of up to 60 messages, until the person deletes them,
/// clears this device or signs out. iOS encrypts the file while the device is locked, and it stays out of backups.
/// The web app keeps the same things under the same rules (apps/web/src/lib/chatStore.ts).
struct ChatDisk: Sendable {
    private let folder: URL
    static let standard = ChatDisk(folder: (FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first
        ?? FileManager.default.temporaryDirectory).appending(path: "Chats"))

    init(folder: URL) { self.folder = folder }

    private func file(_ owner: UUID) -> URL { folder.appending(path: owner.uuidString.lowercased() + ".json") }

    /// Throws when there is a file that can't be opened now, such as on a locked device. Whoever asks must not write over it.
    /// Something that isn't a chat is left out.
    func read(_ owner: UUID) throws -> [Chat] {
        guard FileManager.default.fileExists(atPath: file(owner).path) else { return [] }
        let data = try Data(contentsOf: file(owner))
        let kept = (try? JSONDecoder().decode([Lenient<Chat>].self, from: data)) ?? []
        return Array(kept.compactMap(\.wrappedValue).filter { !$0.messages.isEmpty }.prefix(ChatStore.chatLimit))
    }

    func write(_ chats: [Chat], owner: UUID) throws {
        guard !chats.isEmpty else { return try erase(owner) }
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        #if canImport(Darwin)
        let options: Data.WritingOptions = [.atomic, .completeFileProtection]
        #else
        let options: Data.WritingOptions = .atomic
        #endif
        try JSONEncoder().encode(chats).write(to: file(owner), options: options)
        #if canImport(Darwin)
        var written = file(owner), values = URLResourceValues()
        values.isExcludedFromBackup = true
        try written.setResourceValues(values)
        #endif
    }

    func erase(_ owner: UUID) throws {
        guard FileManager.default.fileExists(atPath: file(owner).path) else { return }
        try FileManager.default.removeItem(at: file(owner))
    }

    /// There is a file, also while nobody has opened the account yet.
    var holdsSomething: Bool { (try? FileManager.default.contentsOfDirectory(atPath: folder.path).isEmpty) == false }

    func files(for owner: UUID) -> DeviceFiles {
        DeviceFiles.check(folder, owned: [file(owner)])
    }

    /// One person is signed in at a time. Whatever someone else left behind goes.
    func eraseAll(except owner: UUID? = nil) {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        for left in files where left.lastPathComponent != owner.map({ file($0).lastPathComponent }) {
            try? FileManager.default.removeItem(at: left)
        }
    }
}

// MARK: How a chat is written down

extension Chat: Codable {
    private enum CodingKeys: CodingKey { case id, name, mode, look, changedAt, messages }

    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        id = try record.decode(UUID.self, forKey: .id)
        name = try record.decodeIfPresent(String.self, forKey: .name).flatMap { $0.isEmpty ? nil : $0.cut(to: Chat.titleLimit) }
        mode = try record.decode(Mode.self, forKey: .mode)
        look = try record.decode(String.self, forKey: .look).cut(to: AriesRequest.longestLook)
        changedAt = try record.decode(Date.self, forKey: .changedAt)
        messages = try record.decode([Lenient<ChatMessage>].self, forKey: .messages).compactMap(\.wrappedValue).suffix(Chat.messageLimit)
    }

    func encode(to encoder: any Encoder) throws {
        var record = encoder.container(keyedBy: CodingKeys.self)
        try record.encode(id, forKey: .id)
        try record.encodeIfPresent(name, forKey: .name)
        try record.encode(mode, forKey: .mode)
        try record.encode(look, forKey: .look)
        try record.encode(changedAt, forKey: .changedAt)
        try record.encode(messages, forKey: .messages)
    }
}

extension ChatCard: Codable {
    private enum Kind: String, Codable { case invoice, blankInvoice, terms, design, reminders, page }
    private enum CodingKeys: CodingKey { case kind, invoice, options, look, steps, page }

    init(from decoder: any Decoder) throws {
        let record = try decoder.container(keyedBy: CodingKeys.self)
        switch try record.decode(Kind.self, forKey: .kind) {
        case .invoice: self = .invoice(try record.decode(InvoiceIdea.self, forKey: .invoice))
        case .blankInvoice: self = .blankInvoice
        case .terms: self = .terms(try record.decode([AnswerCard.Terms].self, forKey: .options))
        case .design: self = .design(try record.decode(String.self, forKey: .look))
        case .reminders: self = .reminders(try record.decode([AnswerCard.Reminder].self, forKey: .steps))
        case .page: self = .page(try record.decode(AnswerCard.Page.self, forKey: .page))
        }
        guard isSound else { throw APIError.decoding }
    }

    func encode(to encoder: any Encoder) throws {
        var record = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .invoice(let idea):
            try record.encode(Kind.invoice, forKey: .kind)
            try record.encode(idea, forKey: .invoice)
        case .blankInvoice:
            try record.encode(Kind.blankInvoice, forKey: .kind)
        case .terms(let options):
            try record.encode(Kind.terms, forKey: .kind)
            try record.encode(options.map { ["title": $0.title, "text": $0.text] }, forKey: .options)
        case .design(let look):
            try record.encode(Kind.design, forKey: .kind)
            try record.encode(look, forKey: .look)
        case .reminders(let steps):
            try record.encode(Kind.reminders, forKey: .kind)
            try record.encode(steps.map(Step.init), forKey: .steps)
        case .page(let page):
            try record.encode(Kind.page, forKey: .kind)
            try record.encode(page.rawValue, forKey: .page)
        }
    }

    private struct Step: Encodable {
        let when: String
        let days: Int
        init(_ step: AnswerCard.Reminder) {
            when = step.when.rawValue
            days = step.days
        }
    }

    private var isSound: Bool {
        switch self {
        case .invoice(let idea): idea.items.count <= 20
        case .terms(let options): (1...3).contains(options.count) && options.allSatisfy(\.isSound)
        case .reminders(let steps): (1...5).contains(steps.count) && steps.allSatisfy { (0...90).contains($0.days) && ($0.days == 0) == ($0.when == .on) }
        case .design(let look): !look.isEmpty && look.utf16.count <= AriesRequest.longestLook
        case .blankInvoice, .page: true
        }
    }
}

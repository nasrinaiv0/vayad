import Foundation
import Observation

/// The chats with Aries: what was said, what is being worked on and who may answer. `ChatDisk` keeps them on this device.
///
/// A simple invoice, a page or ready-made wording is worked out on this device, with Apple's model for a sentence about an
/// invoice when the device has it. Text leaves the device in two cases only, each after the person allowed it: to Aries
/// AI, and a look described for a design. An answer proposes a next step, and nothing is issued, sent or changed.
@MainActor @Observable
final class ChatStore {
    enum Work: Sendable { case reading, thinking, designing }
    nonisolated static let chatLimit = 20

    /// Chats with something in them, newest first.
    private(set) var history: [Chat] = []
    /// The names of the person's own clients, so an invoice can match one. They are compared here and never sent.
    var clients: [String] = []
    /// What someone started to write in a chat, for as long as the app is open.
    var unsent: [Chat.ID: String] = [:]
    /// What AI painted for the designs in these chats.
    let pictures = DesignPictures()
    private var opened = Chat()
    private var runs: [Chat.ID: Run] = [:]
    /// The person said "Not now" to the question about AI. It isn't asked again unless they ask for it.
    private var saidLater = false
    private var reopened: Chat.ID?
    /// A design or a background that waits for the person's yes.
    private var wish: (chat: Chat.ID, go: @MainActor (ChatReach) -> Void)?

    private let reader: (any InvoiceReading)?
    private let patience: Duration
    private let consent: AiConsent
    @ObservationIgnored private var owner: UUID?
    @ObservationIgnored private var disk: ChatDisk?
    @ObservationIgnored private var isBehind = false
    @ObservationIgnored private var ended = false

    init(reader: (any InvoiceReading)? = DeviceReader.shared, patience: Duration = .seconds(20), consent: AiConsent? = nil) {
        self.reader = reader
        self.patience = patience
        self.consent = consent ?? .shared
    }

    /// The open chat. A new one joins the list with its first message.
    var current: Chat { history.first { $0.id == opened.id } ?? opened }
    /// What Aries is doing for the open chat.
    var work: Work? { runs[opened.id]?.work }
    /// Apple's model on this device can read a sentence now.
    var readsSentences: Bool { reader?.isReady == true }

    // MARK: Keeping

    /// Reads this account's chats and keeps them on this device from now on. Call it when the account opens and when the
    /// app comes forward: a device that was locked can refuse both reading and writing.
    func keep(for person: UUID, on disk: ChatDisk = .standard) {
        guard !ended else { return }
        guard owner == nil else {
            if isBehind { save() }
            return
        }
        guard let kept = try? disk.read(person) else { return }
        owner = person
        self.disk = disk
        disk.eraseAll(except: person)
        let new = history
        history = Array((new + kept.filter { chat in !new.contains { $0.id == chat.id } }).prefix(Self.chatLimit))
        if !new.isEmpty { save() }
    }

    /// The person signed out. Their chats leave this device, and nothing is written any more.
    func end() {
        ended = true
        wish = nil
        pictures.forget()
        runs = [:]
        unsent = [:]
        if let owner { try? disk?.erase(owner) }
        history = []
        opened = Chat()
    }

    private func save() {
        guard !ended, let owner, let disk else { return }
        do {
            try disk.write(history, owner: owner)
            isBehind = false
        } catch { isBehind = true }
    }

    // MARK: The list

    func startNew(_ mode: Chat.Mode = .general) { opened = Chat(mode: mode) }

    func open(_ id: Chat.ID) {
        if let chat = history.first(where: { $0.id == id }) { opened = chat }
    }

    /// An empty name goes back to the first message. The order of the list stays.
    func rename(_ id: Chat.ID, to name: String) {
        guard let place = history.firstIndex(where: { $0.id == id }) else { return }
        let wanted = name.trimmed.cut(to: Chat.titleLimit)
        history[place].name = wanted.isEmpty ? nil : wanted
        save()
    }

    func delete(_ id: Chat.ID) {
        if wish?.chat == id { wish = nil }
        runs[id] = nil
        unsent[id] = nil
        history.removeAll { $0.id == id }
        if opened.id == id { startNew() }
        save()
    }

    func deleteAll() {
        wish = nil
        pictures.forget()
        runs = [:]
        unsent = [:]
        history = []
        startNew()
        save()
    }

    // MARK: Talking

    /// A message from the bar under a page. It never continues a design chat, where it would go to the design service, or a
    /// chat that Aries is still busy with.
    func begin(_ text: String, with reach: ChatReach = ChatReach()) {
        if current.mode == .design || work != nil { startNew() }
        send(text, with: reach)
    }

    func send(_ text: String, with reach: ChatReach = ChatReach()) {
        let message = text.trimmed.cut(to: ChatQuestion.questionLimit)
        guard !message.isEmpty, work == nil else { return }
        reopened = nil
        let chat = current
        if wish?.chat == chat.id { wish = nil }
        add(.person(message), to: chat.id, starting: chat)
        respond(in: chat.id, with: reach)
    }

    /// Answers the person's last message once more, or for the first time when the app closed before the answer came.
    func askAgain(with reach: ChatReach) { respond(in: opened.id, with: reach) }

    func stop() {
        guard let run = runs.removeValue(forKey: opened.id) else { return }
        add(run.work == .designing ? .problem(String(localized: "Stopped. Nothing was changed."), retry: nil)
            : .problem(String(localized: "Stopped."), retry: .ask), to: opened.id)
    }

    /// Makes three designs that follow a description.
    func design(_ look: String, with reach: ChatReach) { design(look, in: opened.id, with: reach) }

    /// Shows another of the designs in one message.
    func choose(_ index: Int, in message: ChatMessage.ID) {
        guard let chat = history.firstIndex(where: { $0.id == opened.id }),
              let place = history[chat].messages.firstIndex(where: { $0.id == message }),
              case .designs(var designs) = history[chat].messages[place].content, designs.made.designs.indices.contains(index) else { return }
        designs.index = index
        history[chat].messages[place].content = .designs(designs)
        save()
    }

    // MARK: The question about AI

    func allowsAI(_ reach: ChatReach) -> Bool { allows(.answers, reach) }
    private func allows(_ use: AiConsent.Use, _ reach: ChatReach) -> Bool { reach.person.map { consent.allows($0, use) } ?? false }

    /// Aries AI could answer here if the person allowed it.
    private func mayAsk(_ reach: ChatReach) -> Bool {
        reach.ask != nil && reach.person != nil && !allowsAI(reach) && !(current.mode == .design && reach.draw != nil)
    }
    /// The person's last message has no answer: AI needs their choice, or the app closed while Aries was working.
    private var isWaiting: Bool { work == nil && current.messages.last?.isPerson == true }

    func asksAboutAI(_ reach: ChatReach) -> Bool { mayAsk(reach) && (isWaiting || reopened == opened.id) }
    /// Someone who said not now can still change their mind under an answer from this device.
    func offersAI(_ reach: ChatReach) -> Bool { mayAsk(reach) && saidLater }
    func isUnanswered(_ reach: ChatReach) -> Bool { !mayAsk(reach) && isWaiting }

    func askAboutAI() { reopened = opened.id }

    /// Answers what was waiting for this. Allowing it in the menu of an answered chat sends nothing by itself.
    func allowAI(with reach: ChatReach) {
        let answers = isWaiting || reopened == opened.id
        reopened = nil
        guard let person = reach.person else { return }
        consent.change(to: true, for: person)
        if answers { respond(in: opened.id, with: reach) }
    }

    /// Turned off in the menu. From now on Aries answers from this device, and offers AI under its answers.
    func refuseAI(_ reach: ChatReach) {
        saidLater = true
        if let person = reach.person { consent.change(to: false, for: person) }
    }

    func notNow(with reach: ChatReach) {
        saidLater = true
        reopened = nil
        guard isWaiting, let text = current.asked?.text else { return }
        add(here(text, AriesRequest.read(text, clients: clients, usual: reach.currency), ai: reach.ask != nil), to: opened.id)
    }

    // MARK: The question about designs

    /// The person's yes is missing for a design or a background in the open chat.
    var asksAboutDesigns: Bool { wish?.chat == opened.id && work == nil }

    /// Does `go` at once when this account allows designs, and otherwise after the person said yes.
    func whenDesignsAllowed(_ reach: ChatReach, in id: Chat.ID? = nil, _ go: @escaping @MainActor (ChatReach) -> Void) {
        if allows(.designs, reach) { return go(reach) }
        wish = (id ?? opened.id, go)
    }

    func allowDesigns(with reach: ChatReach) {
        guard let person = reach.person, let wish else { return }
        self.wish = nil
        consent.change(to: true, for: person, .designs)
        wish.go(reach)
    }

    /// Not now. It is asked again only when the person asks for another design.
    func keepDesignsHere() {
        guard let chat = wish?.chat else { return }
        wish = nil
        add(.answer(.init(text: String(localized: "Nothing was sent. You can look at the ready-made designs instead."), card: .page(.templates))), to: chat)
    }

    // MARK: Answers

    private func respond(in id: Chat.ID, with reach: ChatReach) {
        guard runs[id] == nil, let chat = history.first(where: { $0.id == id }), let text = chat.asked?.text else { return }
        let request = AriesRequest.read(text, clients: clients, usual: reach.currency)
        if chat.mode == .design, reach.draw != nil, !isRealInvoice(request) {
            if case .design(let look) = request, look.count > 2 { return describe(look, in: chat, with: reach) }
            return describe(AriesRequest.refined(chat.look, with: text), in: chat, with: reach)
        }
        if case .design(let look) = request {
            if reach.draw != nil { return describe(look, in: chat, with: reach) }
            return add(.answer(.init(text: DeviceAnswer.noDesigns.text, card: DeviceAnswer.noDesigns.card)), to: id)
        }
        // Apple's model on this device comes first for a sentence about an invoice, because then nothing has to be sent.
        if DeviceAnswer.known(text) == nil, AriesRequest.isBilling(text), let reader, reader.isReady {
            run(.reading, in: id, patience: patience) { try await reader.read(text) } then: { store, found in
                if let idea = (try? found.get()).flatMap({ InvoiceIdea.grounded($0, in: text, usual: reach.currency) }) {
                    store.add(.answer(.init(text: DeviceAnswer.invoiceWords, source: .reader, card: .invoice(idea))), to: id)
                } else { store.answer(text, request, in: id, with: reach) }
            }
        } else { answer(text, request, in: id, with: reach) }
    }

    /// A price or one of the person's own clients means a real invoice, also in a design chat.
    private func isRealInvoice(_ request: AriesRequest) -> Bool {
        guard case .invoice(let idea) = request else { return false }
        return idea.items.contains { $0.price != nil } || clients.contains(idea.client)
    }

    private func here(_ text: String, _ request: AriesRequest, ai: Bool, note: String? = nil) -> ChatMessage.Content {
        let answer = DeviceAnswer(to: text, request, ai: ai)
        return .answer(.init(text: answer.text, card: answer.card, note: note))
    }

    private func answer(_ text: String, _ request: AriesRequest, in id: Chat.ID, with reach: ChatReach) {
        guard let ask = reach.ask, !DeviceAnswer(to: text, request).isClear else { return add(here(text, request, ai: reach.ask != nil), to: id) }
        guard allowsAI(reach) else {
            // Without an answer, the question about AI shows.
            if saidLater { add(here(text, request, ai: true), to: id) }
            return
        }
        let question: ChatQuestion
        do {
            let turns = history.first { $0.id == id }?.asked?.turns ?? []
            question = try ChatQuestion(turns, currency: reach.currency, canDesign: reach.draw != nil)
        } catch { return add(.problem(APIError.assistantWords(error), retry: nil), to: id) }
        let said = history.first { $0.id == id }?.messages.filter(\.isPerson).map(\.text) ?? []
        let named = InvoiceIdea.namedCurrency(in: said, usual: reach.currency), currency = named.code ?? reach.currency
        run(.thinking, in: id) { try await ask(question) } then: { store, found in
            switch found {
            case .success(let answer):
                store.add(.answer(.init(text: answer.text, source: .model, card: answer.card.map { ChatCard($0, currency: currency, asksCurrency: named.unclear) },
                                        nothingDone: answer.nothing_done)), to: id)
            case .failure(let error):
                // What this device can answer takes over.
                let reason = APIError.assistantWords(error)
                let own = DeviceAnswer(to: text, request)
                store.add(own.card == nil ? .problem(reason, retry: .ask)
                    : store.here(text, request, ai: true, note: String(localized: "\(reason) This comes from your device.")), to: id)
            }
        }
    }

    private func describe(_ look: String, in chat: Chat, with reach: ChatReach) {
        if let problem = AriesRequest.lookProblem(look) {
            add(.problem(problem, retry: nil), to: chat.id)
        } else if look.count < 3 {
            add(.answer(.init(text: String(localized: "What should your invoice look like? Tell me the colors, mood or pattern."))), to: chat.id, designing: "")
        } else if chat.mode == .design {
            design(look, in: chat.id, with: reach)
        } else {
            add(.answer(.init(text: String(localized: "I can design that."), card: .design(look))), to: chat.id)
        }
    }

    private func design(_ look: String, in id: Chat.ID, with reach: ChatReach) {
        whenDesignsAllowed(reach, in: id) { [weak self] in self?.draw(look, in: id, with: $0) }
    }

    private func draw(_ look: String, in id: Chat.ID, with reach: ChatReach) {
        guard let draw = reach.draw else { return }
        run(.designing, in: id) { try await draw(look) } then: { store, found in
            switch found {
            case .success(let made): store.add(.designs(.init(look: look, made: made)), to: id, designing: look)
            // A declined description is forgotten, so the next message starts from the last look that worked.
            case .failure(let error): store.add(.problem(APIError.designWords(error), retry: .design(look)), to: id, designing: "")
            }
        }
    }

    // MARK: Changing one chat

    /// `designing` makes it a design chat, and a look that isn't empty is the one the next message changes.
    private func add(_ content: ChatMessage.Content, to id: Chat.ID, starting new: Chat? = nil, designing look: String? = nil) {
        // An answer that arrives after its chat was deleted must not bring the chat back.
        guard var chat = history.first(where: { $0.id == id }) ?? new else { return }
        chat.messages = Array((chat.messages + [ChatMessage(content)]).suffix(Chat.messageLimit))
        chat.changedAt = Date()
        if let look {
            chat.mode = .design
            if !look.isEmpty { chat.look = look }
        }
        history = Array(([chat] + history.filter { $0.id != id }).prefix(Self.chatLimit))
        save()
    }

    /// One request at a time for each chat. Closing the sheet or opening another chat lets it finish.
    private func run<Found: Sendable>(_ work: Work, in id: Chat.ID, patience: Duration? = nil, _ job: @escaping @Sendable () async throws -> Found,
                                      then finish: @escaping @MainActor (ChatStore, Result<Found, any Error>) -> Void) {
        guard runs[id] == nil else { return }
        let ticket = UUID()
        let task = Task { [weak self] in
            let found: Result<Found, any Error>
            do { found = .success(try await job()) } catch { found = .failure(error) }
            self?.settle(id, ticket) { finish($0, found) }
        }
        runs[id] = Run(work: work, ticket: ticket, task: task)
        guard let patience else { return }
        Task { [weak self] in
            try? await Task.sleep(for: patience)
            self?.settle(id, ticket) { finish($0, .failure(CancellationError())) }
        }
    }

    /// Only the request that is still wanted gets to answer.
    private func settle(_ id: Chat.ID, _ ticket: UUID, _ finish: (ChatStore) -> Void) {
        guard !ended, runs[id]?.ticket == ticket else { return }
        runs[id] = nil
        finish(self)
    }
}

/// A request that ends when nobody waits for it any more.
private final class Run: Sendable {
    let work: ChatStore.Work
    let ticket: UUID
    private let task: Task<Void, Never>

    init(work: ChatStore.Work, ticket: UUID, task: Task<Void, Never>) {
        self.work = work
        self.ticket = ticket
        self.task = task
    }

    deinit { task.cancel() }
}

extension APIError {
    /// Why there are no designs. The service explains a description that isn't about an invoice in its own words.
    static func designWords(_ error: any Error) -> String {
        switch error as? APIError {
        case .offline: String(localized: "You are offline.")
        case .validation(let words), .server(422, let words?): words
        case .server(401, _), .server(403, _): String(localized: "Sign in again to use Aries AI.")
        case .server(429, _): String(localized: "The AI service has reached its limit. Try again later.")
        default: String(localized: "Designs are unavailable. Try again.")
        }
    }
}

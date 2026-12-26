import XCTest
@testable import Vayad

/// Answers like the draft service: it stores a revision, refuses a second follower and a used number, and works out one line.
final class DraftDesk: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [String: (body: Data, next: String?)] = [:]
    /// The next save is stored, but its answer gets lost.
    var losesAnswer = false
    var refusal: Int?
    /// The numbers that other invoices have.
    var used: Set<String> = []
    /// The number the next invoice gets. Without one the service doesn't answer.
    var next: String? = "INV-0104"
    private(set) var saves: [String] = []

    func answer(_ seen: ServiceStub.Seen) throws -> ServiceStub.Answer {
        lock.lock()
        defer { lock.unlock() }
        let url = seen.request.url?.path ?? "", id = seen.request.url?.lastPathComponent ?? "", method = seen.request.httpMethod
        switch url {
        case "/api/v1/capabilities": return .init(body: #"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":true}"#)
        case "/rest/v1/business_profiles": return .init(body: #"[{"profile":{"use":"business","name":"Luna Studio","tagline":"Design & build","category":"creative","email":"hello@luna.example"}}]"#)
        case "/api/v1/draft/invoice-totals": return .init(body: Self.totals)
        case "/api/v1/personal/clients/design": return .init(body: #"{"id":"cc000000-0000-4000-8000-000000000001","name":"River Lane Studio"}"#)
        case "/api/v1/personal/invoices/next-number":
            guard let next else { throw URLError(.notConnectedToInternet) }
            return .init(body: #"{"number":"\#(next)"}"#)
        default: break
        }
        guard url.hasPrefix("/api/v1/personal/drafts/") else { return .init(status: 404) }
        if method == "GET" {
            guard let found = stored[id] else { return .init(status: 404) }
            return .init(body: complete(found.body, next: found.next))
        }
        if method == "DELETE" {
            stored[id] = nil
            return .init(status: 204, type: "")
        }
        saves.append(id)
        if let refusal { return .init(status: refusal, body: "{}") }
        let previous = seen.json?["previous_draft_id"] as? String
        if let number = seen.json?["draft_number"] as? String, used.contains(number) {
            return .init(status: 422, body: #"{"detail":"This invoice number is already used. Choose another one."}"#)
        }
        if stored[id] == nil {
            if let previous, stored[previous]?.next != nil { return .init(status: 409, body: "{}") }
            stored[id] = (seen.body, nil)
            if let previous { stored[previous]?.next = id }
        }
        if losesAnswer {
            losesAnswer = false
            throw URLError(.networkConnectionLost)
        }
        return .init(body: complete(seen.body, next: nil))
    }

    /// Another device saves a newer revision of `id`.
    func overtake(_ id: UUID, client: String) -> UUID {
        let new = UUID(), old = id.uuidString.lowercased()
        lock.withLock {
            let body = String(decoding: stored[old]?.body ?? Data(), as: UTF8.self).replacingOccurrences(of: "River Lane Studio", with: client)
            stored[old]?.next = new.uuidString.lowercased()
            stored[new.uuidString.lowercased()] = (Data(body.utf8), nil)
        }
        return new
    }

    /// A save from before invoices had numbers.
    func forgetNumber(_ id: UUID) {
        let key = id.uuidString.lowercased()
        lock.withLock {
            guard let kept = stored[key], var record = (try? JSONSerialization.jsonObject(with: kept.body)) as? [String: Any] else { return }
            record["draft_number"] = nil
            stored[key] = ((try? JSONSerialization.data(withJSONObject: record)) ?? kept.body, kept.next)
        }
    }

    private func complete(_ body: Data, next: String?) -> String {
        """
        {"status":"complete","next_draft_id":\(next.map { "\"\($0)\"" } ?? "null"),"snapshot":{"version":1,"content":\(String(decoding: body, as: UTF8.self)),"totals":\(Self.totals)}}
        """
    }
    static let totals = """
        {"currency":"PHP","kind":"provisional","subtotal":"100.00","discount_total":"0.00","taxable_total":"100.00","tax_total":"0.00","total":"100.00",
         "lines":[{"gross":"100.00","discount":"0.00","net":"100.00","tax":"0.00","total":"100.00"}]}
        """
}

final class DraftKeepingTests: XCTestCase {
    private let owner = UUID()
    private let disk = DraftDisk(folder: FileManager.default.temporaryDirectory.appending(path: "vayad-drafts-" + UUID().uuidString))
    private var grant: AccountService.Grant {
        .init(access_token: "session", expiresAt: Date().addingTimeInterval(300), user: .init(id: owner, email: nil, factors: nil))
    }
    override func tearDown() { disk.eraseAll() }

    @MainActor private func store(_ service: AccountService? = nil) -> DraftStore {
        DraftStore(grant: grant, service: service ?? ServiceStub.service { _ in .init(status: 500) }, disk: disk)
    }
    @MainActor private func until(_ done: () -> Bool) async throws {
        for _ in 0..<200 where !done() { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(done())
    }
    /// A Premium draft that is typed and calculated.
    @MainActor private func premium(_ desk: DraftDesk) async throws -> DraftStore {
        let service = ServiceStub.service { try desk.answer($0) }
        let draft = store(service)
        await draft.follow(premium: true, service: service)
        draft.currency = "PHP"
        draft.clientName = "River Lane Studio"
        draft.lines[0].unitPrice = "100.00"
        try await until { draft.amounts != nil }
        return draft
    }

    @MainActor func testWhatIsTypedIsThereAgainAfterTheAppCloses() async throws {
        let first = store()
        first.clientName = "Harbor Café"
        first.notes = "Deliver at the side door"
        first.lines[0].description = "Menu design"
        first.lines[0].discountAmount = "5"
        first.senderName = "Luna Studio"
        XCTAssertEqual(first.deviceState, .saving)
        try await until { first.deviceState == .saved }

        let again = store()
        XCTAssertEqual(again.form, first.form)
        XCTAssertEqual(again.senderName, "Luna Studio")
        XCTAssertFalse(again.isBlank)
        again.startBlank()
        XCTAssertTrue(store().isBlank)
        XCTAssertEqual(store().senderName, "Luna Studio", "The name belongs to the person, not to one invoice")
        again.cancel()
        XCTAssertNil(disk.read(owner), "Signing out leaves nothing behind")
    }

    @MainActor func testAnotherPersonNeverFindsTheDraft() throws {
        let mine = store()
        mine.clientName = "Harbor Café"
        mine.flush()
        let other = AccountService.Grant(access_token: "other", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil))
        XCTAssertTrue(DraftStore(grant: other, service: ServiceStub.service { _ in .init(status: 500) }, disk: disk).isBlank)
        XCTAssertNil(disk.read(owner))
    }

    @MainActor func testALockKeepsTheDraftAndStopsSharing() {
        let draft = store()
        draft.clientName = "Harbor Café"
        let permit = draft.exportPermit
        draft.suspend()
        XCTAssertFalse(permit.isValid)
        XCTAssertEqual(disk.read(owner)?.form?.client, "Harbor Café")
        draft.renew(grant)
        XCTAssertTrue(draft.exportPermit.isValid)
        XCTAssertEqual(draft.clientName, "Harbor Café")
    }

    @MainActor func testSavingSendsAnUnchangedDraftOnlyOnce() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        XCTAssertFalse(draft.isSafeToReplace)
        await draft.autosave()
        XCTAssertEqual(draft.cloud, .saved)
        XCTAssertTrue(draft.isSafeToReplace)
        await draft.autosave()
        let repeated = await draft.save()
        XCTAssertTrue(repeated)
        XCTAssertEqual(desk.saves.count, 1)
        XCTAssertEqual(ServiceStub.requests.last { $0.request.httpMethod == "POST" }?.json?["client_name"] as? String, "River Lane Studio")

        // The link to the saved revision survives a restart, so the next save follows it.
        let service = ServiceStub.service { try desk.answer($0) }
        let again = store(service)
        await again.follow(premium: true, service: service)
        XCTAssertTrue(again.isSaved)
        again.notes = "Thank you"
        XCTAssertEqual(again.cloud, .idle)
        try await until { again.amounts != nil }
        await again.save()
        XCTAssertEqual(ServiceStub.requests.last?.json?["previous_draft_id"] as? String, desk.saves[0])
        let words = await again.keepLookForClient()
        XCTAssertEqual(words, "New invoices for River Lane Studio start with this design.")
        let asked = ServiceStub.requests.count
        again.form.designOf = "River Lane Studio"
        let kept = await again.keepLookForClient()
        XCTAssertEqual(kept, "New invoices for River Lane Studio keep their earlier design.")
        XCTAssertEqual(ServiceStub.requests.count, asked, "A design that nobody could read isn't replaced")
    }

    @MainActor func testANewInvoiceLeavesTheOneBeforeItAlone() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        await draft.save()
        let first = try XCTUnwrap(draft.saved?.id)
        // Something is still typed there, and the editor closed a moment ago.
        draft.notes = "Thank you"
        let closing = Task { await draft.autosave() }
        await Task.yield()
        desk.next = "INV-0105"
        let free = await draft.makesRoom()
        await closing.value
        XCTAssertTrue(free, "The open invoice is saved without a question")
        XCTAssertEqual(desk.saves.count, 2)

        try await draft.start(.blank)
        XCTAssertTrue(draft.isBlank)
        draft.clientName = "Harbor Café"
        draft.lines[0].unitPrice = "250.00"
        try await until { draft.amounts != nil && draft.nextNumber == "INV-0105" }
        await draft.save()
        let sent = try XCTUnwrap(ServiceStub.requests.last { $0.request.httpMethod == "POST" && $0.json?["client_name"] != nil }?.json)
        XCTAssertNil(sent["previous_draft_id"], "It is an invoice of its own")
        XCTAssertEqual(sent["draft_number"] as? String, "INV-0105")
        XCTAssertEqual(desk.saves.count, 3)
        try await draft.open(first)
        XCTAssertEqual(draft.clientName, "River Lane Studio")
    }

    @MainActor func testAnInvoiceThatCannotBeSavedKeepsItsPlace() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        for status in [503, 409] {
            desk.refusal = status
            let free = await draft.makesRoom(), copied = await draft.duplicateSaved()
            XCTAssertFalse(free, "The person is asked before anything takes its place")
            XCTAssertFalse(copied, "A copy never takes the place of an invoice that is nowhere else")
            XCTAssertEqual(draft.clientName, "River Lane Studio")
            XCTAssertNotNil(draft.pending)
            guard case .failed = draft.cloud else { return XCTFail("The page says why") }
        }
        desk.refusal = nil
        desk.used = ["INV-0104"]
        let used = await draft.duplicateSaved()
        XCTAssertFalse(used)
        XCTAssertTrue(draft.isNumberUsed)

        draft.premium = false
        let device = await draft.duplicateSaved()
        XCTAssertFalse(device, "The Free plan keeps one invoice")
        draft.premium = true
        draft.use(number: "INV-0120")
        let copied = await draft.duplicateSaved()
        XCTAssertTrue(copied)
        XCTAssertNil(draft.saved)
        XCTAssertEqual(draft.fields.number, "")
        XCTAssertEqual(draft.clientName, "River Lane Studio")
    }

    @MainActor func testAClientsInvoiceStartsWithTheirAddressAndDesign() async throws {
        let desk = DraftDesk(), draft = try await premium(desk), own = ClientDesign(design: try PremiumCollection.bundled()[1])
        await draft.save()
        let free = await draft.makesRoom()
        XCTAssertTrue(free)
        try await draft.start(.client(DraftClient(name: "Harbor Café", email: "hello@harbor.example", design: own)))
        XCTAssertNil(draft.saved)
        XCTAssertEqual(draft.clientName, "Harbor Café")
        XCTAssertEqual(draft.printed.customer.email, "hello@harbor.example")
        XCTAssertEqual(draft.printed.look.design, own.design)
    }

    @MainActor func testALostAnswerSendsTheSameSaveAgain() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        desk.losesAnswer = true
        await draft.save()
        XCTAssertEqual(draft.cloud, .failed(APIError.offline.localizedDescription))
        XCTAssertNotNil(disk.read(owner)?.pending, "It is kept before it goes out")

        // The app closed, and something else was typed before the next try.
        let service = ServiceStub.service { try desk.answer($0) }
        let again = store(service)
        await again.follow(premium: true, service: service)
        again.notes = "Thank you"
        try await until { again.amounts != nil }
        let done = await again.save()
        XCTAssertTrue(done)
        XCTAssertEqual(desk.saves.count, 3)
        XCTAssertEqual(desk.saves[0], desk.saves[1], "The service knows it and saves it once")
        XCTAssertEqual(ServiceStub.requests.last?.json?["previous_draft_id"] as? String, desk.saves[1])
        XCTAssertNil(disk.read(owner)?.pending)
    }

    @MainActor func testANewerRevisionIsNeverOverwritten() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        await draft.save()
        let first = try XCTUnwrap(draft.saved?.id)
        let newer = desk.overtake(first, client: "Harbor Café")
        draft.notes = "My words"
        await draft.save()
        XCTAssertEqual(draft.cloud, .conflict)
        await draft.autosave()
        XCTAssertEqual(desk.saves.count, 2, "Nothing goes out until the person has looked")
        XCTAssertEqual(draft.notes, "My words")

        let latest = try await draft.latest()
        XCTAssertEqual(latest.id, newer)
        draft.keepMine(over: latest)
        XCTAssertEqual(draft.clientName, "River Lane Studio")
        await draft.save()
        XCTAssertEqual(ServiceStub.requests.last?.json?["previous_draft_id"] as? String, newer.uuidString.lowercased())
        XCTAssertEqual(draft.cloud, .saved)

        draft.useLatest(latest)
        XCTAssertEqual(draft.clientName, "Harbor Café")
        XCTAssertEqual(draft.notes, "")
        XCTAssertTrue(draft.isSaved)
    }

    @MainActor func testARefusedSaveStartsFresh() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        desk.refusal = 422
        await draft.save()
        XCTAssertEqual(draft.cloud, .failed(APIError.draftWords(APIError.server(422))))
        XCTAssertNil(draft.pending)
        desk.refusal = nil
        await draft.save()
        XCTAssertNotEqual(desk.saves[0], desk.saves[1])
        XCTAssertEqual(draft.cloud, .saved)
    }

    func testNumbersCountOnInTheWayTheyAreWritten() {
        // The same pairs as in invoice-number.spec.ts and supabase/tests/real-invoices.sql, so all three count alike.
        let pairs = ["12/2026": "13/2026", "FV 004/2026": "FV 005/2026", "1/12/2026": "2/12/2026", "7.3.2026": "8.3.2026",
                     "SHOP2-0005-2026": "SHOP2-0006-2026", "INV-2026-2027": "INV-2026-2028", "2026-12-2030": "2026-12-2031", "INV-2026": "INV-2027",
                     "9/2019": "9/2020", "99/2026 B": "100/2026 B", "INV-0009": "INV-0010", "999999999999999": "1000000000000000",
                     String(repeating: "9", count: 80): "", "": "INV-0001", "No number": "INV-0001"]
        let more = ["INV-0103": "INV-0104", "INV-0999": "INV-1000", "9": "10", "2026/7-A": "2026/8-A", "No. 009 (PH)": "No. 010 (PH)",
                    "1234567890123456": "1234567890123457", "5/13/2026": "5/14/2026", "5/12.2026": "5/13.2026"]
        for (last, next) in pairs.merging(more, uniquingKeysWith: { one, _ in one }) { XCTAssertEqual(InvoiceNumber.after(last), next, last) }
    }

    func testTheHigherOfTheTwoCountsWins() {
        XCTAssertTrue(InvoiceNumber.isHigher("INV-0010", than: "inv-9"))
        XCTAssertFalse(InvoiceNumber.isHigher("INV-0009", than: "INV-0009"))
        XCTAssertFalse(InvoiceNumber.isHigher("A-7", than: "B-6"), "They are written in another way")
        XCTAssertTrue(InvoiceNumber.isHigher("10/2026", than: "9/2026"))
        XCTAssertFalse(InvoiceNumber.isHigher("1/2027", than: "9/2026"))
        let cases = [("INV-0001", "", "INV-0001"), ("INV-0001", "A7", "A8"), ("INV-0104", "INV-0110", "INV-0111"),
                     ("INV-0104", "INV-0002", "INV-0104"), ("INV-0104", "A7", "INV-0104"), ("", "A7", "")]
        for (counted, last, next) in cases { XCTAssertEqual(InvoiceNumber.nextFree(counted, last: last), next, "\(counted), \(last)") }
    }

    @MainActor func testNoRoomForANumberIsNoSuggestion() async throws {
        let desk = DraftDesk()
        desk.next = ""
        let draft = try await premium(desk)
        XCTAssertEqual(draft.nextNumber, "")
        XCTAssertEqual(draft.printed.number, "")
        await draft.save()
        XCTAssertTrue(draft.isSaved, "The invoice is kept all the same")
        XCTAssertNil(draft.offeredNumber)
    }

    @MainActor func testAnOlderInvoiceNeverSetsTheCountBack() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        await draft.save()
        let older = try XCTUnwrap(draft.saved?.id)
        desk.next = "INV-0105"
        draft.duplicate()
        try await until { draft.nextNumber == "INV-0105" }
        await draft.save()
        XCTAssertEqual(draft.lastNumber, "INV-0105")
        try await draft.open(older)
        draft.notes = "Thank you"
        let went = await draft.keepFirst()
        XCTAssertTrue(went)
        XCTAssertTrue(draft.isSaved)
        XCTAssertEqual(draft.lastNumber, "INV-0105")
        // What went out unsaved is ahead of the account, so the next one counts on from it.
        desk.next = "INV-0106"
        draft.startBlank()
        try await until { draft.nextNumber == "INV-0106" }
        draft.use(number: "INV-0120")
        draft.clientName = "Harbor Café"
        desk.refusal = 503
        _ = await draft.keepFirst()
        desk.refusal = nil
        draft.startBlank()
        try await until { draft.nextNumber != nil }
        XCTAssertEqual(draft.nextNumber, "INV-0121")
    }

    @MainActor func testANewInvoiceShowsItsNumberAndTakesItWhenItIsSaved() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        XCTAssertEqual(draft.printed.number, "INV-0104")
        XCTAssertEqual(draft.fields.number, "", "Until it is saved the number is only the next free one")
        let permit = draft.exportPermit
        await draft.save()
        XCTAssertTrue(permit.isValid, "The page showed the number already, so its PDF stays good")
        XCTAssertEqual(ServiceStub.requests.last { $0.request.httpMethod == "POST" }?.json?["draft_number"] as? String, "INV-0104")
        XCTAssertEqual(draft.fields.number, "INV-0104")
        XCTAssertTrue(draft.isSaved)

        desk.next = "INV-0105"
        draft.startBlank()
        XCTAssertFalse(draft.printed.number == "INV-0104")
        try await until { draft.printed.number == "INV-0105" }
        XCTAssertTrue(draft.isBlank, "A number alone is nothing to keep")
    }

    @MainActor func testAUsedNumberIsExplainedAndTheNextOneIsOffered() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        desk.used = ["INV-0104"]
        desk.next = "INV-0105"
        let done = await draft.save()
        XCTAssertFalse(done)
        XCTAssertEqual(draft.cloud, .failed("Choose another invoice number, then save again."))
        XCTAssertTrue(draft.isNumberUsed)
        XCTAssertNil(draft.pending, "The same request would be refused again")
        try await until { draft.offeredNumber == "INV-0105" }
        draft.use(number: "INV-0105")
        XCTAssertEqual(draft.cloud, .idle)
        XCTAssertFalse(draft.isNumberUsed)
        await draft.save()
        XCTAssertTrue(draft.isSaved)
        // A saved invoice that takes another one's number is told the same, and it is no conflict of versions.
        draft.use(number: "INV-0104")
        await draft.save()
        XCTAssertTrue(draft.isNumberUsed)
        XCTAssertNotEqual(draft.cloud, .conflict)
    }

    @MainActor func testWithoutANumberNothingIsSaved() async throws {
        let desk = DraftDesk()
        desk.next = nil
        let draft = try await premium(desk)
        XCTAssertNil(draft.nextNumber)
        await draft.save()
        XCTAssertEqual(draft.cloud, .failed(APIError.offline.localizedDescription))
        XCTAssertTrue(desk.saves.isEmpty)
        desk.next = "INV-0104"
        await draft.save()
        XCTAssertEqual(draft.fields.number, "INV-0104")
    }

    @MainActor func testAnOlderInvoiceKeepsItsEmptyNumber() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        await draft.save()
        let id = try XCTUnwrap(draft.saved?.id)
        desk.forgetNumber(id)
        try await draft.open(id)
        XCTAssertEqual(draft.printed.number, "")
        XCTAssertTrue(draft.isSaved)
        await draft.countInvoices()
        XCTAssertEqual(draft.offeredNumber, "INV-0105", "INV-0104 went out from this device")
        XCTAssertEqual(draft.printed.number, "", "It gets one only when the person says so")
        draft.use(number: "INV-0105")
        XCTAssertFalse(draft.isSaved)
        // An earlier version becomes a new invoice with a number of its own.
        _ = desk.overtake(id, client: "Harbor Café")
        try await draft.open(id)
        XCTAssertEqual(draft.fields.number, "")
        XCTAssertTrue(draft.isNew)
    }

    @MainActor func testAnInvoiceIsKeptBeforeItGoesOut() async throws {
        let desk = DraftDesk(), draft = try await premium(desk), permit = draft.exportPermit
        let went = await draft.keepFirst()
        XCTAssertTrue(went)
        XCTAssertTrue(draft.isSaved)
        XCTAssertTrue(permit.isValid)

        // A weak connection doesn't hold it back, and its number is taken all the same.
        desk.next = "INV-0105"
        draft.duplicate()
        try await until { draft.nextNumber == "INV-0105" }
        desk.refusal = 503
        let wentOffline = await draft.keepFirst()
        XCTAssertTrue(wentOffline)
        XCTAssertFalse(draft.isSaved)
        XCTAssertEqual(draft.fields.number, "INV-0105")

        desk.refusal = nil
        desk.used = ["INV-0105"]
        let wentTwice = await draft.keepFirst()
        XCTAssertFalse(wentTwice)
        XCTAssertTrue(draft.isNumberUsed)
    }

    @MainActor func testFreeCountsOnThisDeviceAndTheTitleStays() {
        let draft = store()
        XCTAssertEqual(draft.printed.number, "INV-0001")
        draft.keepNumber()
        XCTAssertEqual(draft.fields.number, "INV-0001")
        draft.use(title: "Tax invoice")
        draft.use(number: "A7")
        draft.keepNumber()
        draft.startBlank()
        XCTAssertEqual(draft.printed.number, "A8")
        XCTAssertEqual(draft.printed.title, "Tax invoice")
        XCTAssertTrue(draft.isBlank)
        draft.flush()
        let again = store()
        XCTAssertEqual(again.printed.number, "A8")
        XCTAssertEqual(again.usualTitle, "Tax invoice")
        again.use(title: " ")
        XCTAssertNil(again.usualTitle)
        XCTAssertNil(again.content.document_title)
    }

    @MainActor func testOpeningDuplicatingAndDeleting() async throws {
        let desk = DraftDesk(), draft = try await premium(desk)
        draft.fields.number = "INV-0042"
        await draft.save()
        let id = try XCTUnwrap(draft.saved?.id)
        draft.startBlank()
        try await draft.open(id)
        XCTAssertEqual(draft.clientName, "River Lane Studio")
        XCTAssertEqual(draft.fields.sender.name, "Luna Studio")
        XCTAssertTrue(draft.isSaved)

        try await draft.duplicate(id)
        XCTAssertNil(draft.saved)
        XCTAssertEqual(draft.fields.number, "", "Two invoices never share a number")
        XCTAssertEqual(draft.form.issued, Dates.today())

        _ = desk.overtake(id, client: "Harbor Café")
        try await draft.open(id)
        XCTAssertNil(draft.saved, "An earlier revision opens as the start of a new draft")

        let latest = try await draft.service.latestDraft(id, grant: grant)
        try await draft.open(latest.id)
        try await draft.deleteSaved()
        XCTAssertTrue(draft.isBlank)
        do {
            try await draft.open(latest.id)
            XCTFail("Deleted")
        } catch { XCTAssertEqual(error as? APIError, .server(404)) }
    }

    @MainActor func testANewInvoiceStartsWithTheBusinessAndTheClient() async throws {
        let desk = DraftDesk(), service = ServiceStub.service { try desk.answer($0) }
        let draft = store(service)
        let gold = try XCTUnwrap(PremiumCollection.bundled().first)
        draft.fill(client: "Dirk", email: "dirk@example.com", design: ClientDesign(design: gold))
        // The plan and the profile may be known only after the draft was started.
        await draft.follow(premium: true, service: service)
        XCTAssertEqual(draft.content.customer?.email, "dirk@example.com")
        XCTAssertEqual(draft.content.customer?.name, "Dirk")
        XCTAssertEqual(draft.content.sender?.name, "Luna Studio")
        XCTAssertEqual(draft.content.presentation?.tagline, "Design & build")
        XCTAssertEqual(draft.content.presentation?.design, gold)
        await draft.follow(premium: false, service: service)
        XCTAssertNil(draft.content.presentation?.design, "Free prints Standard")
        XCTAssertEqual(draft.fields.look.design, gold, "The draft keeps its design for a later upgrade")
    }

    @MainActor func testTermsAndLongEntries() {
        let draft = store()
        draft.termsDays = 10
        XCTAssertEqual(draft.termsDays, 14)
        XCTAssertEqual(draft.askedDays, 10)
        draft.termsDays = 0
        XCTAssertNil(draft.askedDays)
        XCTAssertEqual(draft.content.invoice.terms, "Due on receipt")
        draft.clientName = String(repeating: "é", count: 130)
        XCTAssertEqual(draft.clientName.count, 120)
        draft.lines[0].unitPrice = String(repeating: "9", count: 201)
        XCTAssertEqual(draft.lines[0].unitPrice, DraftLine.tooLong, "A shortened number would be another price")
        draft.lines = Array(repeating: DraftLine(), count: 60)
        XCTAssertEqual(draft.lines.count, 50)
    }

    func testDays() {
        XCTAssertEqual(Dates.adding(30, to: "2026-12-25"), "2027-01-24")
        XCTAssertEqual(Dates.today(Dates.local("2026-12-25")), "2026-12-25")
        XCTAssertEqual(Dates.saved("2026-12-25T12:00:00.123456+00:00"), Dates.today(Date(timeIntervalSince1970: 1_798_200_000)))
    }
}

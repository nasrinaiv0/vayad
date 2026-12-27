import XCTest
@testable import Vayad

@MainActor final class DraftEditingTests: XCTestCase {
    private let wallet = PaymentMethod(name: "GCash", details: "Luna Studio\n0000 000 0000")
    private let bank = PaymentMethod(name: "Bank transfer", details: "Harbor Bank 0012 3456")

    private func store(_ answer: @escaping @Sendable (ServiceStub.Seen) throws -> ServiceStub.Answer = { _ in .init(status: 404, body: "{}") }) -> DraftStore {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                            user: .init(id: UUID(), email: nil, factors: nil)), service: ServiceStub.service(answer))
        addTeardownBlock { @MainActor in draft.cancel() }
        return draft
    }

    func testTheStandardPageRepeatsTheMethodsAndADesignDoesNot() throws {
        var fields = DraftFields()
        fields.pay(with: [wallet, bank], extra: "Use your invoice number.")
        let repeated = PaymentMethod.text([wallet, bank])
        XCTAssertEqual(fields.payment, repeated + "\n\nUse your invoice number.")
        XCTAssertEqual(fields.extraWords, "Use your invoice number.")
        XCTAssertEqual(fields.extraLimit, 1000 - repeated.unicodeScalars.count - 2)
        fields.wear(try PremiumCollection.bundled().first, background: nil)
        XCTAssertEqual(fields.payment, "Use your invoice number.", "The design prints the methods itself")
        fields.wear(nil, background: "gone")
        XCTAssertEqual(fields.payment, repeated + "\n\nUse your invoice number.")
        XCTAssertNil(fields.look.background, "The standard page has no picture behind it")
        fields.pay(with: [], extra: "")
        XCTAssertEqual(fields.payment, "")
    }

    /// An untouched invoice went all the way to Send as "Item 1" for nothing and for nobody.
    func testTheReviewSaysWhatIsMissingAndAnEmptyInvoiceStays() {
        let draft = store()
        XCTAssertEqual(draft.missing, [.client, .item])
        XCTAssertFalse(draft.canGoOut)
        draft.clientName = "River Lane"
        XCTAssertEqual(draft.missing, [.item])
        draft.lines[0].description = "Research"
        XCTAssertEqual(draft.missing, [.price])
        XCTAssertTrue(draft.canGoOut, "Something may well cost nothing")
        draft.lines[0].unitPrice = "1250"
        XCTAssertEqual(draft.missing, [])
    }

    /// A slip in the year, such as 26202, gave a day that nothing could read again.
    func testAYearThatMakesNoSenseIsNotKept() throws {
        let draft = store()
        let before = draft.form.issued
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .current
        for year in [26202, 1899, 2101] {
            draft.issueDate = try XCTUnwrap(calendar.date(from: DateComponents(year: year, month: 12, day: 12)))
            XCTAssertEqual(draft.form.issued, before, "\(year)")
        }
        draft.issueDate = try XCTUnwrap(calendar.date(from: DateComponents(year: 2100, month: 12, day: 31, hour: 12)))
        XCTAssertEqual(draft.form.issued, "2100-12-31")
        draft.issueDate = try XCTUnwrap(calendar.date(from: DateComponents(year: 1900, month: 1, day: 2)))
        XCTAssertEqual(draft.form.issued, "1900-01-02")
    }

    /// Rupiah and dong: fifteen million is an everyday price, and the account keeps nine digits.
    func testAPriceOfTenMillionOrMoreIsKept() {
        let draft = store()
        draft.lines[0].unitPrice = "15000000"
        XCTAssertFalse(draft.exceedsSavedPriceLimit)
        draft.lines[0].unitPrice = "999999999.9999"
        XCTAssertFalse(draft.exceedsSavedPriceLimit)
        draft.lines[0].unitPrice = "1000000000"
        XCTAssertTrue(draft.exceedsSavedPriceLimit)
    }

    func testItemsTakeThePlaceOfTheEmptyFirstLine() {
        let draft = store()
        XCTAssertEqual(draft.room, 50)
        draft.add([DraftLine(description: "Research", unitPrice: "1250")])
        XCTAssertEqual(draft.lines.map(\.description), ["Research"])
        XCTAssertEqual(draft.room, 49)
        draft.add((0..<60).map { DraftLine(description: "Item \($0)") })
        XCTAssertEqual(draft.lines.count, 50)
        XCTAssertEqual(draft.lines.first?.description, "Research")
        draft.add([DraftLine(description: "Too many")])
        XCTAssertEqual(draft.lines.count, 50)
    }

    func testAnInvoiceFollowsAChangeOfTheSavedMethods() {
        var fields = DraftFields()
        fields.pay(with: [wallet], extra: "")
        var renamed = wallet
        renamed.name = "GCash business"
        fields.follow(saved: [wallet, bank], to: [renamed, bank])
        XCTAssertEqual(fields.methods, [renamed], "The changed one stays on, and the one that was off stays off")
        fields.follow(saved: [renamed, bank], to: [bank])
        XCTAssertEqual(fields.methods, [])
    }

    func testLinesComeAndGoWithoutLosingOne() throws {
        let draft = store()
        draft.lines[0].description = "Booking website"
        let added = try XCTUnwrap(draft.addLine())
        draft.dropIfBlank(added)
        XCTAssertEqual(draft.lines.count, 1, "An empty line would print as an item without a price")
        let second = try XCTUnwrap(draft.addLine())
        draft.lines[1].description = "Care plan"
        draft.dropIfBlank(second)
        XCTAssertEqual(draft.lines.count, 2)
        let first = draft.lines[0]
        let removed = try XCTUnwrap(draft.removeLine(first.id))
        draft.restore(removed.line, at: removed.index)
        XCTAssertEqual(draft.lines.map(\.description), ["Booking website", "Care plan"])
        draft.removeLine(first.id)
        XCTAssertNil(draft.removeLine(second), "An invoice keeps at least one line")
        while draft.addLine() != nil {}
        XCTAssertEqual(draft.lines.count, DraftForm.mostLines)
    }

    func testALineSaysWhatItCosts() {
        var line = DraftLine(description: "Care plan", quantity: "3", unit: "month", unitPrice: "4000.00", discountPercent: "10", taxPercent: "12")
        let price = Money.format(string: "4000.00", currency: "PHP")
        XCTAssertEqual(line.detail(currency: "PHP"), "3 month × \(price) · −10% · tax 12%")
        line.taxIncluded = true
        line.discountPercent = "0"
        XCTAssertEqual(line.detail(currency: "PHP"), "3 month × \(price) · tax 12% included")
        XCTAssertEqual(DraftLine(unitPrice: "12,").detail(currency: "PHP"), "1 × PHP 12,", "A price that can't be read is shown as typed")
    }

    func testANameIsKeptAndAnEditThatChangesNothingIsNoEdit() {
        let draft = store()
        draft.fields.sender.name = draft.fields.sender.name
        XCTAssertTrue(draft.isBlank)
        draft.nameSender("NasrinAI Software Development")
        XCTAssertEqual(draft.printed.sender.name, "NasrinAI Software Development")
        XCTAssertTrue(draft.isBlank, "A name for every invoice doesn't start this one")
        draft.fields.reference = "PO 12"
        draft.nameSender("Dirk")
        XCTAssertEqual(draft.printed.sender.name, "Dirk")
        XCTAssertEqual(draft.printed.look.sender_label, "Dirk")
    }

    func testAnotherClientStartsWithTheirOwnContactDetails() {
        let draft = store()
        draft.choose(DraftClient(name: "River Lane Studio", email: "hello@example.com"))
        draft.fields.customer.address = "River Lane 1"
        draft.choose(DraftClient(name: "River Lane Studio"))
        XCTAssertEqual(draft.fields.customer.address, "River Lane 1", "The same client keeps what was typed")
        XCTAssertEqual(draft.fields.customer.email, "hello@example.com")
        draft.choose(DraftClient(name: "Dirk"))
        XCTAssertEqual(draft.fields.customer, DraftContent.Party())
    }

    func testAClientBringsTheirOwnDesignOnlyWhileTheInvoiceIsTheirs() async throws {
        let design = try XCTUnwrap(PremiumCollection.bundled().first)
        let spec = String(decoding: try JSONEncoder().encode(design), as: UTF8.self)
        let client = Contact(name: "River Lane Studio", email: "hello@example.com")
        let draft = store { seen in
            guard seen.request.url?.path.hasPrefix("/api/v1/personal/clients/") == true else { return .init(status: 404, body: "{}") }
            return .init(body: """
                {"id":"\(client.id.uuidString.lowercased())","name":"River Lane Studio","email":"hello@example.com","design":{"design":\(spec)},
                 "money":[],"estimate_count":0,"estimates":[],"activity":[]}
                """)
        }
        draft.premium = true
        let used = await draft.choose(client)
        XCTAssertTrue(used)
        XCTAssertEqual(draft.fields.look.design, design)
        XCTAssertEqual(draft.fields.customer.email, "hello@example.com")
        draft.startBlank()
        let lookup = Task { await draft.choose(client) }
        while draft.clientName.isEmpty { await Task.yield() }
        draft.clientName = "Dirk"
        let late = await lookup.value
        XCTAssertFalse(late, "The answer came after another name was typed")
        XCTAssertNil(draft.fields.look.design)
    }

    private let dirk = Contact(name: "Dirk", email: "dirk@example.com")
    private func idea(_ client: String) -> InvoiceIdea {
        InvoiceIdea(client: client, items: [.init(description: "Web Design", quantity: "3", unit: "hours", price: "80")], currency: "EUR", termsDays: 14, checks: [])
    }
    /// The directory has these clients. Their pages answer only when `design` is given.
    private func premium(_ contacts: [Contact], design: String? = nil) -> DraftStore {
        let rows = String(decoding: (try? JSONEncoder().encode(contacts)) ?? Data(), as: UTF8.self), dirk = dirk
        let draft = store { seen in
            let path = seen.request.url?.path ?? ""
            if path == "/rest/v1/workspace_clients" { return .init(body: rows) }
            guard let design, path.hasSuffix(dirk.id.uuidString.lowercased()) else { return .init(status: 503, body: "{}") }
            return .init(body: """
                {"id":"\(dirk.id.uuidString.lowercased())","name":"Dirk","email":"dirk@example.com","design":\(design),
                 "money":[],"estimate_count":0,"estimates":[],"activity":[]}
                """)
        }
        draft.premium = true
        return draft
    }

    func testAnInvoiceFromTheChatIsForTheClientInTheDirectory() async throws {
        let own = try XCTUnwrap(PremiumCollection.bundled().first)
        let draft = premium([dirk, Contact(name: "Dirk Studio")], design: "{\"design\":" + String(decoding: try JSONEncoder().encode(own), as: UTF8.self) + "}")
        draft.fill(idea("dirk"))
        await draft.lookUpClient(in: [])
        XCTAssertEqual(draft.clientName, "Dirk")
        XCTAssertEqual(draft.fields.customer.email, "dirk@example.com")
        XCTAssertEqual(draft.fields.look.design, own)
        XCTAssertFalse(draft.isDesignUnread)
        XCTAssertEqual([draft.currency, draft.lines[0].unitPrice, String(draft.termsDays)], ["EUR", "80", "14"])

        let free = store()
        free.fill(idea("Dirk"))
        await free.lookUpClient(in: [LocalContact(name: "Dirk", email: "dirk@example.com")])
        XCTAssertEqual(free.fields.customer.email, "dirk@example.com", "A contact on this device")
    }

    func testADesignThatWasNotReadIsNeverReplaced() async throws {
        let draft = premium([dirk])
        draft.fill(idea("Dirk"))
        await draft.lookUpClient(in: [])
        XCTAssertEqual(draft.fields.customer.email, "dirk@example.com")
        XCTAssertTrue(draft.isDesignUnread, "Their page didn't answer")
        draft.fields.look.sender_label = "Dirk Studio"
        XCTAssertTrue(draft.isDesignUnread, "Another name on the page is no design")
        draft.fields.wear(try PremiumCollection.bundled().first, background: nil)
        XCTAssertFalse(draft.isDesignUnread, "The person chose this one, so saving may keep it")

        let twins = premium([dirk, Contact(name: "Dirk")], design: "null")
        twins.fill(idea("Dirk"))
        await twins.lookUpClient(in: [])
        XCTAssertTrue(twins.isDesignUnread, "Nobody can tell which of the two is meant")
        twins.clientName = "River Lane"
        XCTAssertFalse(twins.isDesignUnread)

        let new = premium([], design: "null")
        new.fill(idea("Dirk"))
        await new.lookUpClient(in: [])
        XCTAssertFalse(new.isDesignUnread, "A new client has no design to lose")
    }
}

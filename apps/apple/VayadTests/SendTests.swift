import LocalAuthentication
import XCTest
@testable import Vayad

/// Sending an invoice: which apps are offered, what the client reads, and what Vayad keeps. The web app does the same
/// in features/send.
@MainActor final class SendTests: XCTestCase {
    private let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600), user: .init(id: UUID(), email: nil, factors: nil))
    private nonisolated static let dirk = "cc000000-0000-4000-8000-000000000001"
    private let message = InvoiceMessage(business: "NasrinAI Software Development", label: "INV-0104", currency: "PHP", total: "1200.00", dueDate: "2026-12-31",
                                         payments: [PaymentMethod(name: "Wallet", details: "0900 000 0001", code: "https://pay.nasrinai.example/wallet")])

    private func card(email: String = "", phone: String = "", channel: String = "") -> String {
        #"{"id":"\#(Self.dirk)","name":"Dirk","email":"\#(email)","phone":"\#(phone)","messenger":"","instagram":"dirk.v","telegram":"","channel":"\#(channel)","opted_out":false}"#
    }
    private func party(_ name: String = "Dirk", email: String = "", phone: String = "") -> DraftContent.Party { .init(name: name, email: email, phone: phone) }
    private func desk(_ party: DraftContent.Party) -> SendDesk { SendDesk(message, to: party, home: "PH") }

    // MARK: The apps

    func testTheClientsOwnChoiceComesFirstAndMissingDetailsLast() {
        var client = ClientCard(name: "Dirk", email: "dirk@example.com", instagram: "dirk.v")
        XCTAssertEqual(SendChoice.all(for: client, on: .iphone).map(\.app), [.email, .instagram, .whatsapp, .viber, .line, .messenger, .telegram, .sms])
        XCTAssertEqual(SendChoice.all(for: client, on: .iphone).map { $0.detail(client) },
                       ["dirk@example.com", "@dirk.v", "You choose the chat there", "You choose the chat there", "You choose the chat there",
                        "Add a username", "Add a username", "Add a number"])
        client.preferred = .telegram
        client.phone = "+639170000001"
        let choices = SendChoice.all(for: client, on: .iphone)
        XCTAssertEqual(choices.map(\.app), [.telegram, .email, .whatsapp, .instagram, .sms, .viber, .line, .messenger])
        XCTAssertEqual(choices.first?.detail(client), "+63 917 000 0001")
        XCTAssertFalse(SendChoice.all(for: client, on: .computer).contains { $0.app == .sms || $0.app == .line })
    }

    func testAButtonSaysWhatATapDoes() {
        XCTAssertEqual(SendWay.App.email.button(paste: false), "Open your mail app")
        XCTAssertEqual(SendWay.App.sms.button(paste: true), "Open your messages")
        XCTAssertEqual(SendWay.App.whatsapp.button(paste: false), "Open WhatsApp")
        XCTAssertEqual(SendWay.App.messenger.button(paste: true), "Copy and open Messenger")
        for app in SendWay.App.allCases { XCTAssertTrue(app.opened.contains("can’t see")) }
    }

    func testAMissingDetailIsReadLikeOnTheClientsPage() {
        XCTAssertEqual(SendWay.Missing.email.read(" dirk@example.com ", region: "PH"), "dirk@example.com")
        XCTAssertEqual(SendWay.Missing.phone.read("0917 000 0001", region: "PH"), "+639170000001")
        XCTAssertEqual(SendWay.Missing.instagram.read("https://www.instagram.com/dirk.v/", region: "PH"), "dirk.v")
        for (missing, typed) in [(SendWay.Missing.email, "dirk"), (.phone, "12"), (.telegram, "a b"), (.messenger, ""), (.phone, " ")] {
            XCTAssertNil(missing.read(typed, region: "PH"), typed)
        }
    }

    func testAPhoneNumberIsShownInGroups() {
        XCTAssertEqual(PhoneNumber.shown("+639170000001"), "+63 917 000 0001")
        XCTAssertEqual(PhoneNumber.shown("+15550000001"), "+1 555 000 0001")
        XCTAssertEqual(PhoneNumber.shown("0917"), "0917")
        XCTAssertEqual(PhoneNumber.shown(""), "")
    }

    // MARK: The message

    func testTheMessageSaysWhatTheWebSays() throws {
        XCTAssertEqual(InvoiceMessage.words(for: "Dirk"), "Hi Dirk,\n\nHere is your invoice. Let me know if you have any questions.")
        XCTAssertEqual(InvoiceMessage.words(for: " "), "Hello,\n\nHere is your invoice. Let me know if you have any questions.")
        XCTAssertEqual(message.subject, "Invoice INV-0104 from NasrinAI Software Development")
        var titled = message
        titled.title = "Tax invoice"
        XCTAssertEqual(titled.subject, "Tax invoice INV-0104 from NasrinAI Software Development")
        let bare = InvoiceMessage(business: "", label: InvoiceWords.title, currency: "PHP", total: "1.00", dueDate: "2026-12-31", payments: [], title: "Billing statement")
        XCTAssertEqual(bare.subject, "Billing statement")
        XCTAssertEqual(InvoiceWords.subject("Invoice", from: ""), "Invoice")
        XCTAssertEqual(InvoiceWords.subject("Invoice 7", from: " "), "Invoice 7")
        let client = ClientCard(name: "Dirk", email: "dirk@example.com", phone: "+639170000001")
        let added = "INV-0104: PHP 1,200.00, due Dec 31, 2026\n\nWallet\n0900 000 0001\nhttps://pay.nasrinai.example/wallet\n\nNasrinAI Software Development"
        XCTAssertEqual(message.added(.whatsapp, to: client, on: .iphone), added)
        guard case .open(let chat) = message.way(.whatsapp, to: client, saying: "Hi Dirk", on: .iphone) else { return XCTFail("WhatsApp must open") }
        XCTAssertEqual(chat.text, "Hi Dirk\n\n" + added)
        XCTAssertFalse(message.changes("Hi Dirk", in: .whatsapp, to: client, on: .iphone))
        guard case .open(let mail) = message.way(.email, to: client, saying: "Hi", on: .iphone) else { return XCTFail("Email must open") }
        XCTAssertTrue(mail.link.absoluteString.hasPrefix("mailto:dirk@example.com?subject=Invoice%20INV-0104%20from%20NasrinAI"))
    }

    func testThePersonSeesWhatAnAppLeavesOut() throws {
        let client = ClientCard(name: "Dirk", phone: "+639170000001", messenger: "dirk")
        func note(_ app: SendWay.App, window: Bool = false) throws -> String? {
            guard case .open(let opening) = message.way(app, to: client, saying: "Hi", on: .iphone) else { throw APIError.decoding }
            return message.note(app, opening, hasWindow: window)
        }
        let long = String(repeating: "Thank you for the work we did together. ", count: 8)
        XCTAssertTrue(message.changes(long, in: .viber, to: client, on: .iphone))
        XCTAssertTrue(try XCTUnwrap(note(.viber)).contains("200 characters"))
        XCTAssertFalse(message.added(.sms, to: client, on: .iphone).contains("https"))
        XCTAssertTrue(try XCTUnwrap(note(.sms, window: true)).hasPrefix("Links stay out"))
        XCTAssertTrue(try XCTUnwrap(note(.messenger)).contains("copied for you"))
        XCTAssertEqual(try note(.line), "You choose the chat in LINE.")
        XCTAssertNil(try note(.whatsapp))
    }

    // MARK: The client

    func testTheInvoiceGoesBeforeTheClientsPage() async {
        let desk = desk(party(email: "invoice@example.com"))
        await desk.find(ServiceStub.service { [row = card(email: "dirk@example.com", phone: "+639170000001", channel: "whatsapp")] _ in .init(body: "[\(row)]") }, grant)
        XCTAssertTrue(desk.isKnown)
        XCTAssertEqual(desk.client.id.uuidString.lowercased(), Self.dirk)
        XCTAssertEqual(desk.client.email, "invoice@example.com")
        XCTAssertEqual(desk.client.phone, "+639170000001")
        XCTAssertEqual(desk.client.preferred, .whatsapp)
        let query = ServiceStub.requests.last?.request.url?.query ?? ""
        XCTAssertTrue(query.contains("name=ilike.Dirk&"), query)
        XCTAssertTrue(query.contains("owner_id=eq.\(grant.user.id.uuidString.lowercased())"), query)
    }

    func testTheNumberOnTheInvoiceGoesBeforeTheClientsPage() async {
        let desk = desk(party(phone: "0917 000 0002"))
        await desk.find(ServiceStub.service { [row = card(phone: "+639170000001")] _ in .init(body: "[\(row)]") }, grant)
        XCTAssertEqual(desk.client.phone, "+639170000002")
        XCTAssertEqual(desk.client.instagram, "dirk.v")
    }

    func testNobodyIsGuessedWhenTwoClientsHaveTheName() async {
        let rows = [card(email: "dirk@example.com", phone: "+639170000001"), card(email: "other@example.com", phone: "+639170000003")].joined(separator: ",")
        let service = ServiceStub.service { _ in .init(body: "[\(rows)]") }
        let desk = desk(party())
        await desk.find(service, grant)
        XCTAssertTrue(desk.isKnown)
        XCTAssertTrue(desk.isShared)
        XCTAssertEqual(desk.client.phone, "", "The message would open at another person")
        let kept = await desk.keep(.phone, "+639170000004", service, grant)
        XCTAssertTrue(kept)
        XCTAssertEqual(desk.client.phone, "+639170000004")
        XCTAssertEqual(ServiceStub.requests.filter { $0.request.httpMethod != "GET" }.count, 0, "It counts for this message alone")
        let settled = self.desk(party(email: "Other@example.com"))
        await settled.find(service, grant)
        XCTAssertFalse(settled.isShared)
        XCTAssertEqual(settled.client.phone, "+639170000003")
    }

    func testOnlyTheNewDetailIsKeptOnTheClientsPage() async {
        let desk = desk(party(email: "invoice@example.com"))
        let service = ServiceStub.service { [row = card(email: "dirk@example.com")] _ in .init(body: "[\(row)]") }
        await desk.find(service, grant)
        let kept = await desk.keep(.phone, "+639170000001", service, grant)
        XCTAssertTrue(kept)
        XCTAssertEqual(desk.client.phone, "+639170000001")
        let sent = ServiceStub.requests.last
        XCTAssertEqual(sent?.request.httpMethod, "PATCH")
        XCTAssertEqual(sent?.json as? [String: String], ["phone": "+639170000001"], "Another address on this invoice changes no page")
    }

    func testAClientWithoutAPageGetsOne() async {
        let desk = desk(party("Ana", email: "ana@example.com"))
        let service = ServiceStub.service { seen in seen.request.httpMethod == "POST" ? .init(status: 201, body: "[\(String(data: seen.body, encoding: .utf8) ?? "")]") : .init(body: "[]") }
        await desk.find(service, grant)
        let kept = await desk.keep(.instagram, "ana.designs", service, grant)
        XCTAssertTrue(kept)
        let new = ServiceStub.requests.last?.json
        XCTAssertEqual(new?["name"] as? String, "Ana")
        XCTAssertEqual(new?["email"] as? String, "ana@example.com")
        XCTAssertEqual(new?["instagram"] as? String, "ana.designs")
    }

    func testAnUnreadPageIsNotMadeTwiceAndTheMessageStillGoes() async {
        let desk = desk(party())
        let service = ServiceStub.service { _ in .init(status: 503) }
        await desk.find(service, grant)
        XCTAssertTrue(desk.isKnown)
        let kept = await desk.keep(.phone, "+639170000001", service, grant)
        XCTAssertFalse(kept)
        XCTAssertEqual(ServiceStub.requests.filter { $0.request.httpMethod != "GET" }.count, 0)
        XCTAssertTrue(desk.message.way(.sms, to: desk.client, saying: "Hi", on: .iphone).opens)
    }

    // MARK: Handing it over

    func testNothingGoesOutWhenTheInvoiceChangedOrThePlanEnded() async throws {
        let service = ServiceStub.service { _ in .init(status: 500) }
        let account = NativeAccount(service: service, vault: Empty()), draft = DraftStore(grant: grant, service: service)
        addTeardownBlock { @MainActor in draft.cancel() }
        let permit = draft.exportPermit
        draft.clientName = "Dirk"
        let changed = await account.release("Hi", of: draft, permit)
        XCTAssertNil(changed)
        XCTAssertEqual(account.shareNotice, "This invoice changed. Close this and send it again.")
        let signedOut = await account.release("Hi", of: draft, draft.exportPermit)
        XCTAssertNil(signedOut, "Nobody is signed in here")
        XCTAssertFalse(account.shareNotice.isEmpty)
    }

    // MARK: Reminders afterwards

    func testRemindersAreOfferedOnlyWhereTheyCanStart() async {
        let invoice = ClientProfile.Estimate(id: UUID(), number: "INV-0104", issue_date: "2026-12-01", due_date: "2026-12-31", currency: "PHP",
                                             total: "1200.00", balance: "1200.00", state: .due)
        let desk = desk(party()), plans = MessageDesk()
        XCTAssertFalse(desk.offers(invoice, plans), "Not before the running reminders are known")
        await plans.load(ServiceStub.service { seen in .init(body: "[]") }, grant)
        XCTAssertTrue(desk.offers(invoice, plans))
        XCTAssertFalse(desk.offers(nil, plans))
    }

    // MARK: A contact on this device

    func testAFreeContactBringsTheirAddress() {
        let account = NativeAccount(vault: Empty()), device = DeviceClients()
        var dirk = device.save(ClientCard(name: "Dirk", email: "dirk@example.com"), account)
        XCTAssertEqual(account.contacts.map(\.email), ["dirk@example.com"])
        dirk.email = "new@example.com"
        device.save(dirk, account)
        XCTAssertEqual(account.contacts.map(\.email), ["new@example.com"])
        XCTAssertEqual(account.contacts.first?.id, dirk.id)
    }

    private struct Empty: SessionVault {
        let holdsSession = false
        func save(_ session: SavedSession) -> Bool { false }
        func open(_ context: LAContext?) async throws -> SavedSession? { nil }
        func erase() {}
    }
}

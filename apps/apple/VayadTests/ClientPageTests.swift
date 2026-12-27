import LocalAuthentication
import XCTest
@testable import Vayad

@MainActor final class ClientPageTests: XCTestCase {
    private let client = UUID()
    private let grant = AccountService.Grant(access_token: "session", expiresAt: Date().addingTimeInterval(300),
                                             user: .init(id: UUID(), email: nil, factors: nil))

    private var row: String {
        """
        [{"id":"\(client)","name":"Dirk","email":"dirk@example.com","phone":"+639170000001","messenger":"dirk.v","instagram":"","telegram":"dirk_v",
          "channel":"telegram","opted_out":false}]
        """
    }
    private var page: String {
        """
        {"id":"\(client)","name":"Dirk","email":"dirk@example.com","design":null,"estimate_count":1,
         "money":[{"currency":"PHP","collected":"0.00","due":"500.00","overdue":"0.00"}],
         "estimates":[{"id":"\(client)","number":"INV-0104","issue_date":"2026-12-01","due_date":"2026-12-28","currency":"PHP","total":"500.00","balance":"500.00","state":"due"}],
         "activity":[]}
        """
    }
    private var service: AccountService {
        let row = row, page = page
        return ServiceStub.service { seen in .init(body: seen.request.url?.path.hasPrefix("/rest/") == true ? row : page) }
    }

    // MARK: What the person types

    func testANumberIsSavedTheWayEveryAppReadsIt() {
        for (typed, region, saved) in [("0917 000 0001", "PH", "+639170000001"), ("917-000-0001", "PH", "+639170000001"),
                                       ("63 917 000 0001", "PH", "+639170000001"), ("+44 (20) 7946 0000", "PH", "+442079460000"),
                                       ("0044 20 7946 0000", "PH", "+442079460000"), ("06 1234 5678", "IT", "+390612345678"),
                                       ("(202) 555-0100", "US", "+12025550100"), ("٠٩١٧٠٠٠٠٠٠١", "PH", "+639170000001"), ("", "PH", "")] {
            XCTAssertEqual(PhoneNumber.read(typed, region: region), saved, typed)
        }
        for wrong in ["12", "+", "call me", "0917 000 0001 ext 5", "+0 917 000 0001", "1234567890123456"] {
            XCTAssertNil(PhoneNumber.read(wrong, region: "PH"), wrong)
        }
        XCTAssertTrue(PhoneNumber.split("+639170000001", home: "NL") == ("PH", "9170000001"))
        XCTAssertTrue(PhoneNumber.split("+12025550100", home: "CA") == ("CA", "2025550100"))
        XCTAssertTrue(PhoneNumber.split("+12025550100", home: "PH") == ("US", "2025550100"))
        XCTAssertEqual(PhoneNumber.home(Locale(identifier: "nl_NL")), "NL")
        XCTAssertEqual(PhoneNumber.home(Locale(identifier: "en")), "PH")
    }

    func testAPastedProfileLinkBecomesTheUsername() throws {
        var form = ClientForm(ClientCard(id: client, name: " Dirk\n", email: " dirk@example.com "), home: "PH")
        form.messenger = "https://www.facebook.com/dirk.v?ref=1"
        form.instagram = "@dirk_v"
        form.telegram = "t.me/dirk_v"
        form.number = "0917 000 0001"
        form.preferred = .telegram
        XCTAssertEqual(try form.card().get(), ClientCard(id: client, name: "Dirk", email: "dirk@example.com", phone: "+639170000001",
                                                         messenger: "dirk.v", instagram: "dirk_v", telegram: "dirk_v", channel: "telegram"))
        form.messenger = "https://facebook.com/profile.php?id=100012345"
        XCTAssertEqual(try form.card().get().messenger, "100012345")
        form.messenger = "https://m.me/dirk.v/"
        XCTAssertEqual(try form.card().get().messenger, "dirk.v")
    }

    func testEachMistakeIsNamed() {
        let good = ClientForm(ClientCard(name: "Dirk"), home: "PH")
        func problem(_ change: (inout ClientForm) -> Void) -> ClientForm.Problem? {
            var form = good
            change(&form)
            guard case .failure(let problem) = form.card() else { return nil }
            return problem
        }
        XCTAssertNil(problem { _ in })
        XCTAssertEqual(problem { $0.name = " " }, .name)
        XCTAssertEqual(problem { $0.name = String(repeating: "a", count: 121) }, .name)
        XCTAssertEqual(problem { $0.email = "dirk@example" }, .email)
        XCTAssertEqual(problem { $0.number = "123" }, .phone)
        XCTAssertEqual(problem { $0.messenger = "https://example.com/dirk" }, .messenger)
        XCTAssertEqual(problem { $0.instagram = "dirk v" }, .instagram)
        XCTAssertEqual(problem { $0.telegram = "dv" }, .telegram)
    }

    func testTheWayTheyLikeBestComesFirst() {
        var card = ClientCard(name: "Dirk", email: "a+b@example.com", phone: "+639170000001", telegram: "dirk_v", channel: "telegram")
        XCTAssertEqual(card.ways, [.telegram, .email, .sms, .whatsapp])
        XCTAssertEqual(card.chat(.email)?.absoluteString, "mailto:a%2Bb@example.com")
        XCTAssertEqual(card.chat(.sms)?.absoluteString, "sms:+639170000001")
        XCTAssertEqual(card.chat(.whatsapp)?.absoluteString, "https://wa.me/639170000001")
        card.preferred = .viber
        XCTAssertEqual(card.ways, [.email, .sms, .whatsapp, .telegram], "Viber opens no chat by itself")
        XCTAssertEqual(ClientCard(name: "Dirk").ways, [])
    }

    // MARK: The page

    func testThePageKnowsWhoTheyAreAndWhatTheyOwe() async throws {
        let shown = ClientPage(id: client, name: "Dirk")
        await shown.load(service, grant)
        XCTAssertEqual(shown.shape, .ready)
        XCTAssertTrue(shown.knowsWays)
        XCTAssertEqual(shown.card.phone, "+639170000001")
        XCTAssertEqual(shown.profile?.money.first?.due, "500.00")
    }

    /// Without a design of their own, their invoices look like the business, so its page shows that look and its name.
    func testAClientWithoutADesignFollowsTheBusiness() async throws {
        let row = row, page = page
        let webp = "data:image/webp;base64," + Data("RIFF0000WEBPVP8 ".utf8).base64EncodedString()
        let own = ClientDesign(design: try PremiumCollection.bundled()[1], background: webp)
        let design = String(decoding: try AccountService.json(own.design), as: UTF8.self)
        func service(_ business: String) -> AccountService {
            ServiceStub.service { seen in
                let path = seen.request.url?.path ?? ""
                return .init(body: path.hasSuffix("business_profiles") ? business : path.hasPrefix("/rest/") ? row : page)
            }
        }
        let shown = ClientPage(id: client, name: "Dirk")
        await shown.load(service(#"[{"profile":{"use":"business","design":\#(design),"background":"\#(webp)"}}]"#), grant)
        XCTAssertEqual(shown.usual, own)
        await shown.load(service("not json"), grant)
        XCTAssertEqual(shown.usual, own, "A lost answer changes nothing")
        await shown.load(service("[]"), grant)
        XCTAssertEqual(shown.usual, ClientDesign(), "Vayad's standard paper")
    }

    func testAPageWithoutWaysIsStillReadableButNotSaved() async throws {
        let page = page
        let shown = ClientPage(id: client, name: "Dirk")
        await shown.load(ServiceStub.service { seen in seen.request.url?.path.hasPrefix("/rest/") == true ? .init(status: 400) : .init(body: page) }, grant)
        XCTAssertEqual(shown.shape, .ready)
        XCTAssertEqual(shown.card.email, "dirk@example.com")
        XCTAssertFalse(shown.knowsWays, "Saving now would clear the phone number")
    }

    func testHistoryThatIsNotOnYetIsNotAnError() async throws {
        let row = row
        func service(_ capabilities: String) -> AccountService {
            ServiceStub.service { seen in
                switch seen.request.url?.path ?? "" {
                case "/api/v1/capabilities": .init(body: capabilities)
                case let path where path.hasPrefix("/rest/"): .init(body: row)
                default: .init(status: 503, body: #"{"detail":"Not now"}"#)
                }
            }
        }
        let off = ClientPage(id: client, name: "Dirk")
        await off.load(service(#"{"verified_identity":true,"premium_designs":true}"#), grant)
        XCTAssertEqual(off.shape, .ready)
        XCTAssertNil(off.profile)
        let broken = ClientPage(id: client, name: "Dirk")
        await broken.load(service(#"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":true}"#), grant)
        XCTAssertEqual(broken.shape, .failed)
        let gone = ClientPage(id: client, name: "Dirk")
        await gone.load(ServiceStub.service { _ in .init(status: 404) }, grant)
        XCTAssertEqual(gone.shape, .missing)
    }

    func testAChangedCardIsWrittenWhole() async throws {
        let service = service
        try await service.changeCard(ClientCard(id: client, name: "Dirk", phone: "+639170000001", opted_out: true), grant: grant)
        let sent = try XCTUnwrap(ServiceStub.requests.last)
        XCTAssertEqual(sent.request.httpMethod, "PATCH")
        XCTAssertEqual(sent.json?.keys.sorted(), ["channel", "email", "instagram", "messenger", "name", "opted_out", "phone", "telegram"])
        XCTAssertEqual(sent.request.url?.query?.contains("&workspace_id=is.null&owner_id=eq.\(grant.user.id.uuidString.lowercased())&id=eq.\(client.uuidString.lowercased())"), true)
    }

    // MARK: Payments

    func testALostAnswerSendsTheSamePaymentAgain() async throws {
        let shown = ClientPage(id: client, name: "Dirk")
        await shown.load(service, grant)
        let form = PaymentForm(try XCTUnwrap(shown.profile?.estimates.first))
        XCTAssertEqual(form.amount, "500.00")
        let lost = await form.send(for: client, ServiceStub.service { _ in throw URLError(.networkConnectionLost) }, grant)
        XCTAssertNil(lost)
        XCTAssertEqual(form.problem, .unknown)
        let first = try XCTUnwrap(form.unsettled)
        form.amount = "1.00"
        let answer = await form.send(for: client, service, grant)
        XCTAssertNotNil(answer)
        XCTAssertEqual(ServiceStub.requests.last?.json?["id"] as? String, first.id.uuidString)
        XCTAssertEqual(ServiceStub.requests.last?.json?["amount"] as? String, "500.00")
        XCTAssertNil(form.unsettled)
    }

    func testARefusedPaymentCanBeCorrected() async throws {
        let estimate = try XCTUnwrap(ClientProfile.decode(Data(page.utf8)).estimates.first)
        for (status, problem) in [(409, PaymentForm.Problem.changed), (422, .invalid), (403, .unknown)] {
            let form = PaymentForm(estimate)
            _ = await form.send(for: client, ServiceStub.service { _ in .init(status: status) }, grant)
            XCTAssertEqual(form.problem, problem)
            XCTAssertNil(form.unsettled)
        }
        let form = PaymentForm(estimate)
        let service = service
        for wrong in ["", "0", "0.00", "-5", "1,5", "1.234", "abc"] {
            form.amount = wrong
            let answer = await form.send(for: client, service, grant)
            XCTAssertNil(answer)
            XCTAssertEqual(form.problem, .invalid, wrong)
        }
        XCTAssertTrue(ServiceStub.requests.isEmpty, "A wrong amount never leaves the device")
        // 500.00 is left to pay. More than that is said at once, with the amount, and nothing is sent.
        form.amount = "500.01"
        let over = await form.send(for: client, service, grant)
        XCTAssertNil(over)
        XCTAssertEqual(form.problem, .tooMuch)
        XCTAssertTrue(ServiceStub.requests.isEmpty)
    }

    /// The service says why it refused. "The balance changed" was said to someone who had only typed too much.
    func testARefusalSaysTheServicesReason() async throws {
        let estimate = try XCTUnwrap(ClientProfile.decode(Data(page.utf8)).estimates.first)
        let form = PaymentForm(estimate)
        let refusing = ServiceStub.service { _ in .init(status: 409, body: #"{"detail":"That is more than the balance left to pay"}"#) }
        _ = await form.send(for: client, refusing, grant)
        XCTAssertEqual(form.problem, .changed)
        XCTAssertEqual(form.refusal, "That is more than the balance left to pay. Close this and check the invoice.")
        _ = await form.send(for: client, ServiceStub.service { _ in .init(status: 409, body: #"{"detail":"This payment changed. Refresh and try again."}"#) }, grant)
        XCTAssertEqual(form.refusal, "This payment changed. Refresh and try again. Close this and check the invoice.")
        _ = await form.send(for: client, ServiceStub.service { _ in .init(status: 403) }, grant)
        XCTAssertNil(form.refusal)
    }

    // MARK: The list

    func testTheListGrowsAndNeverShowsARowTwice() async throws {
        let rows = (0..<51).map { "{\"id\":\"\(UUID())\",\"name\":\"Client \($0)\",\"email\":\"\"}" }
        let service = ServiceStub.service { seen in
            let later = seen.request.url?.query?.contains("offset=50") == true
            return .init(body: "[" + (later ? [rows[49], rows[50]] : rows).joined(separator: ",") + "]")
        }
        let list = ClientList()
        await list.load(matching: "", service, grant)
        XCTAssertTrue(list.hasMore)
        await list.more(matching: "", service, grant)
        guard case .ready(let shown) = list.state else { return XCTFail("No rows") }
        XCTAssertEqual(shown.count, 51)
        XCTAssertEqual(Set(shown.map(\.id)).count, 51)
        XCTAssertFalse(list.hasMore)
        await list.load(matching: "x", ServiceStub.service { _ in .init(status: 500) }, grant)
        guard case .failed(let words) = list.state else { return XCTFail("The problem is hidden") }
        XCTAssertEqual(words, "Your client directory could not be loaded.")
    }

    func testSiriOpensAClientOnlyWhenOneIsMeant() {
        let rows = [Contact(name: "Dirk"), Contact(name: "Dirk & Co"), Contact(name: "Café Norte")]
        XCTAssertEqual(ClientList.match("dirk", in: rows), rows[0])
        XCTAssertEqual(ClientList.match("cafe", in: rows), rows[2])
        XCTAssertNil(ClientList.match("co", in: [rows[1], Contact(name: "Coast")]))
        XCTAssertNil(ClientList.match("Harbor", in: rows))
    }

    // MARK: On this device

    func testContactsOnThisDeviceGoWithTheAccount() async throws {
        let account = NativeAccount(vault: NoVault()), device = DeviceClients()
        let dirk = device.save(ClientCard(name: "Dirk", phone: "+639170000001"), account)
        device.save(ClientCard(name: "Ana"), account)
        XCTAssertEqual(device.all(account).map(\.name), ["Ana", "Dirk"])
        XCTAssertEqual(account.contacts.count, 2)
        var changed = dirk
        changed.email = "dirk@example.com"
        XCTAssertEqual(device.save(changed, account).id, dirk.id)
        changed.name = "Dirk V"
        let renamed = device.save(changed, account)
        XCTAssertEqual(device.all(account).map(\.name), ["Ana", "Dirk V"])
        XCTAssertEqual(device.all(account).last?.phone, "+639170000001")
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertEqual(device.all(account).last?.phone, "+639170000001", "Only what has no name is dropped")
        device.remove(renamed.id, account)
        XCTAssertEqual(device.all(account).map(\.name), ["Ana"])
        account.contacts.removeAll()
        try await Task.sleep(for: .milliseconds(20))
        XCTAssertTrue(device.isEmpty, "Nothing about a client outlives its contact")
    }

    func testNoAppIsLeftAloneUnderAFullRow() {
        XCTAssertEqual((1...8).map { TileRows.perRow($0, fitting: 4) }, [1, 2, 3, 4, 3, 3, 4, 4])
        XCTAssertEqual(TileRows.perRow(5, fitting: 9), 5)
        XCTAssertEqual(TileRows.perRow(5, fitting: 1), 1)
        XCTAssertEqual(TileRows.perRow(0, fitting: 0), 1)
    }

    private struct NoVault: SessionVault {
        let holdsSession = false
        func save(_ session: SavedSession) -> Bool { false }
        func open(_ context: LAContext?) async throws -> SavedSession? { nil }
        func erase() {}
    }
}

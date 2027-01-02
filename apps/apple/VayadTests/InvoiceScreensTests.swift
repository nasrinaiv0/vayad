#if os(iOS)
import SwiftUI
import LocalAuthentication
import XCTest
@testable import Vayad

/// The invoice pages with made-up invoices. The answers come from this file, so nothing is requested.
@MainActor final class InvoiceScreensTests: XCTestCase {
    /// Holds a sign-in for this test only.
    private final class Pocket: SessionVault, @unchecked Sendable {
        private var saved: SavedSession?
        init(_ person: UUID) { saved = SavedSession(refreshToken: "saved", person: person, appleIdentifier: nil) }
        var holdsSession: Bool { saved != nil }
        func save(_ session: SavedSession) -> Bool { saved = session; return true }
        func open(_ context: LAContext?) async throws -> SavedSession? { saved }
        func erase() { saved = nil }
    }
    nonisolated private static let ids = (0..<4).map { UUID(uuidString: "cd000000-0000-4000-8000-00000000010\($0)")! }

    nonisolated private static func answer(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        let path = seen.request.url?.path ?? "", query = seen.request.url?.query(percentEncoded: false) ?? ""
        switch path {
        case "/api/v1/capabilities":
            return .init(body: #"{"verified_identity":true,"premium_designs":true,"complete_drafts_configured":true,"draft_privacy_configured":true}"#)
        case "/rest/v1/business_profiles":
            return .init(body: #"""
                [{"profile":{"use":"business","name":"NasrinAI Software Development","tagline":"Software for small teams","category":"technology",
                 "email":"hello@nasrinai.example","bankName":"Harbor Bank","accountName":"NasrinAI Software Development","accountNumber":"0012 3456",
                 "paymentMethods":[{"name":"GCash","details":"NasrinAI Software Development\n0900 000 0000","code":"https://pay.nasrinai.example/gcash"},
                                   {"name":"Card","details":"Visa and Mastercard","code":"https://pay.nasrinai.example/card"}],
                 "policies":"Payment is due within 30 days."}}]
                """#)
        case "/api/v1/personal/invoices/next-number": return .init(body: #"{"number":"INV-0105"}"#)
        case "/api/v1/draft/invoice-totals":
            return .init(body: #"""
                {"currency":"PHP","kind":"provisional","subtotal":"48000.00","discount_total":"0.00","taxable_total":"48000.00","tax_total":"5760.00","total":"53760.00",
                 "lines":[{"gross":"36000.00","discount":"0.00","net":"36000.00","tax":"4320.00","total":"40320.00"},
                          {"gross":"12000.00","discount":"0.00","net":"12000.00","tax":"1440.00","total":"13440.00"}]}
                """#)
        case "/api/v1/personal/invoices":
            if query.contains("state=paid") { return .init(body: #"{"invoices":[],"next":null}"#) }
            // The days follow today, so the pictures say the same words every day.
            func row(_ place: Int, _ client: String, _ number: String, _ total: String, left: String, in days: Int, _ state: String) -> String {
                let due = Dates.adding(days, to: Dates.today())
                return """
                    {"id":"\(ids[place])","root_id":"\(ids[place])","number":\(number),"client_id":"\(ids[place])","client_name":"\(client)",
                     "issue_date":"\(Dates.adding(-30, to: due))","due_date":"\(due)","currency":"PHP","total":"\(total)","balance":"\(left)","state":"\(state)",
                     "saved_at":"2026-12-25T08:00:00Z"}
                    """
            }
            return .init(body: #"{"next":null,"invoices":["# + [
                row(0, "Dirk", "\"INV-0104\"", "53760.00", left: "53760.00", in: 30, "due"),
                row(1, "River Lane Studio", "\"INV-0103\"", "6000.00", left: "2000.00", in: 1, "partly_paid"),
                row(2, "Harbor Café", "\"INV-0102\"", "18500.00", left: "18500.00", in: -3, "overdue"),
                row(3, "Luna Studio", "null", "9000.00", left: "0.00", in: -12, "paid"),
            ].joined(separator: ",") + "]}")
        case "/rest/v1/invoice_drafts":
            return .init(body: "[{\"id\":\"\(ids[3])\",\"currency\":\"PHP\",\"created_at\":\"2026-08-02T08:00:00Z\",\"items\":[{\"quantity\":\"1\",\"unit_price\":\"5.00\"}],\"archive\":null}]")
        case "/rest/v1/workspace_clients" where query.contains("name=ilike"):
            return .init(body: #"[{"id":"\#(ids[0])","name":"Dirk","email":"dirk@example.com","phone":"+639170000001","messenger":"dirk","instagram":"","telegram":"","channel":"whatsapp","opted_out":false}]"#)
        case "/api/v1/personal/messages": return .init(body: "[]")
        case "/api/v1/templates/VAY-001/draft.pdf": return .init(body: paper, type: "application/pdf")
        default: return .init(status: 404, body: "{}")
        }
    }

    /// A small page in plain letters. It stands in for the service's PDF, so the review has something to show.
    nonisolated private static let paper: String = {
        let words = [(28, 48, 770, "INVOICE"), (13, 48, 735, "NasrinAI Software Development"), (13, 48, 700, "Bill to: Dirk"),
                     (12, 48, 640, "Booking website"), (12, 440, 640, "PHP 40,320.00"), (12, 48, 615, "Care plan, 3 months"),
                     (12, 440, 615, "PHP 13,440.00"), (20, 48, 560, "Total due"), (20, 396, 560, "PHP 53,760.00")]
        let drawing = words.map { "BT /F1 \($0.0) Tf \($0.1) \($0.2) Td (\($0.3)) Tj ET" }.joined(separator: "\n")
        let parts = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
                     "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
                     "<< /Length \(drawing.utf8.count) >>\nstream\n\(drawing)\nendstream", "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]
        var file = "%PDF-1.4\n", places = [String]()
        for (index, part) in parts.enumerated() {
            places.append(String(format: "%010d 00000 n ", file.utf8.count))
            file += "\(index + 1) 0 obj\n\(part)\nendobj\n"
        }
        let table = file.utf8.count
        return file + "xref\n0 6\n0000000000 65535 f \n" + places.map { $0 + "\n" }.joined() + "trailer << /Size 6 /Root 1 0 R >>\nstartxref\n\(table)\n%%EOF\n"
    }()

    /// Finish one screen fixture, including its device writes, before signing in to the next.
    private func withAccount(paid: Bool, _ capture: @MainActor (NativeAccount, DraftStore) async throws -> Void) async throws {
        let person = UUID(), suite = "vayad-pictures." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                         user: .init(id: person, email: nil, factors: nil))
        let account = NativeAccount(service: ServiceStub.service { Self.answer($0) }, vault: Pocket(person), slots: AccountSlots(defaults: defaults),
                                    checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in paid }))
        await account.resume()
        let draft = try XCTUnwrap(account.draft)
        defer { draft.closeScreenFixture() }
        XCTAssertEqual(draft.owner, person)
        try await capture(account, draft)
    }

    private func picture(_ name: String, dark: Bool = false, on screen: SmallScreen? = nil, _ view: some View) async throws {
        let window = try show(view, on: screen)
        if dark { window.overrideUserInterfaceStyle = .dark }
        defer { close(window) }
        try await Task.sleep(for: .seconds(1.5))
        save(window, "invoice-\(name)")
    }

    private func fill(_ draft: DraftStore) {
        draft.currency = "PHP"
        draft.clientName = "Dirk"
        draft.lines = [DraftLine(description: "Booking website", quantity: "1", unit: "project", unitPrice: "36000.00", taxPercent: "12"),
                       DraftLine(description: "Care plan, 3 months", quantity: "3", unit: "month", unitPrice: "4000.00", taxPercent: "12")]
    }

    /// Exercise an email code session all the way through a new invoice, an edit and the PDF request.
    /// The test service only returns the fixed, synthetic page above. No live account or mail client is used.
    func testInvoiceAfterEmailCodeSignIn() async throws {
        let person = UUID(), token = UUID().uuidString, suite = "vayad-login." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let service = ServiceStub.service { seen in
            let path = seen.request.url?.path ?? ""
            if path == "/auth/v1/otp" { return .init(body: "{}") }
            if path == "/auth/v1/verify" {
                return .init(body: "{\"user\":{\"id\":\"\(person)\"},\"access_token\":\"\(token)\",\"expires_in\":600}")
            }
            guard seen.token == "Bearer " + token else { return .init(status: 401) }
            if path == "/auth/v1/user" { return .init(body: "{\"id\":\"\(person)\"}") }
            if path.hasPrefix("/api/v1/personal/drafts/") {
                return .init(body: """
                {"status":"complete","snapshot":{"version":1,"content":\(String(decoding: seen.body, as: UTF8.self))}}
                """)
            }
            return Self.answer(seen)
        }
        let app = NativeAccount(service: service, vault: NoVault(), slots: AccountSlots(defaults: defaults))
        let address = "\(person)@example.test"
        await app.authenticate("/auth/v1/otp", body: ["email": address])
        XCTAssertNil(app.draft)
        XCTAssertEqual(app.codeEmail, address)
        await app.authenticate("/auth/v1/verify", body: ["email": address, "token": "012345", "type": "email"])
        defer { app.logout() }
        let grant = try XCTUnwrap(app.grant), draft = try XCTUnwrap(app.draft)
        XCTAssertEqual(draft.owner, person)
        XCTAssertTrue(app.premium)
        await draft.follow(premium: app.premium, service: service)
        fill(draft)
        draft.fields.number = "INV-0104"
        let first = PendingDraft(draft.content, after: nil)
        try await service.commit(first, grant: grant)
        draft.notes = "Revised delivery date"
        let edit = PendingDraft(draft.content, after: SavedLink(id: first.id, content: first.content))
        try await service.commit(edit, grant: grant)
        try await app.confirmShare()
        let pdf = try await service.draftPDF(draft.content, grant: grant)
        XCTAssertTrue(pdf.starts(with: Data("%PDF-".utf8)))
        let saves = ServiceStub.requests.filter { $0.request.url?.path.hasPrefix("/api/v1/personal/drafts/") == true }
        XCTAssertEqual(saves.count, 2)
        XCTAssertNil(saves.first?.json?["previous_draft_id"])
        XCTAssertEqual(saves.last?.json?["previous_draft_id"] as? String, first.id.uuidString.lowercased())
        let sent = ServiceStub.requests.last { $0.request.url?.path.hasSuffix("/draft.pdf") == true }
        XCTAssertEqual((sent?.json?["invoice"] as? [String: Any])?["notes"] as? String, draft.notes)
    }

    func testPaidInvoiceFilesAreClosedBeforeFreeScreens() async throws {
        var firstOwner: UUID?
        try await withAccount(paid: true) { _, draft in
            firstOwner = draft.owner
            fill(draft)
            XCTAssertTrue(draft.flush())
            XCTAssertEqual(DraftDisk.standard.files(for: draft.owner), .owned)
        }
        let previous = try XCTUnwrap(firstOwner)
        XCTAssertEqual(DraftDisk.standard.files(for: previous), .empty)
        try await withAccount(paid: false) { account, draft in
            XCTAssertFalse(account.premium)
            XCTAssertNotEqual(draft.owner, previous)
            XCTAssertTrue(draft.isBlank)
        }
    }

    func testTheListOfInvoices() async throws {
        try await withAccount(paid: true) { paid, draft in
            @MainActor func list() -> some View { NavigationStack { InvoicesView(onEditor: {}, onDesigns: {}) }.environment(paid).environment(draft) }
            try await picture("list", list())
            fill(draft)
            try await picture("list-dark", dark: true, list())
            try await picture("list-small", on: .narrow, list())
            try await picture("list-large", list().dynamicTypeSize(.accessibility2))
        }
        try await withAccount(paid: false) { free, own in
            @MainActor func device() -> some View { NavigationStack { InvoicesView(onEditor: {}, onDesigns: {}) }.environment(free).environment(own) }
            try await picture("list-free-new", device())
            fill(own)
            try await picture("list-free", device())
            try await picture("list-free-dark", dark: true, device())
        }
    }

    func testTheEditorAndItsPages() async throws {
        try await withAccount(paid: true) { paid, draft in
            @MainActor func shown(_ page: some View) -> some View { NavigationStack { page }.environment(paid).environment(draft) }
            try await picture("editor-new", shown(EditorView()))
            fill(draft)
            try await picture("editor", shown(EditorView()))
            try await picture("editor-dark", dark: true, shown(EditorView()))
            try await picture("line", shown(LineEditor(draft.lines[0].id, fresh: false) { _ in }))
            try await picture("import", shown(ImportItems { _ in }))
            let cells = ItemSheet.cells(of: "Description,Qty,Unit,Unit price,Tax %\nBrand identity,1,project,\"12,000.00\",12\nMenu design,2,page,1750,12\nTotal,,,15500,")
            try await picture("import-review", shown(ReviewImport(sheet: XCTUnwrap(ItemSheet(name: "quote.csv", cells: cells, room: 50))) { _ in }))
            try await picture("client", shown(EditorClientPage { _ in }))
            try await picture("sender", shown(SenderPage()))
            try await picture("number", shown(NumberPage()))
            draft.usedNumber = "INV-0104"
            draft.fields.number = "INV-0104"
            try await picture("number-used-dark", dark: true, shown(NumberPage()))
            draft.use(title: "Consulting invoice")
            try await picture("title", shown(TitlePage()))
            try await picture("title-dark", dark: true, shown(TitlePage()))
            try await picture("large-text", shown(EditorView()).dynamicTypeSize(.accessibility3))
        }
    }

    func testTheReview() async throws {
        func review(_ account: NativeAccount, _ draft: DraftStore) -> some View {
            NavigationStack { ReviewView() }.environment(account).environment(draft)
        }
        try await withAccount(paid: true) { paid, draft in
            fill(draft)
            await draft.follow(premium: true, service: paid.service)
            try await picture("review", review(paid, draft))
            try await picture("review-dark", dark: true, review(paid, draft))
            try await picture("review-small", on: .narrow, review(paid, draft).dynamicTypeSize(.xxxLarge))
        }
        try await withAccount(paid: false) { free, own in
            fill(own)
            own.nameSender("Dirk")
            try await picture("review-free", review(free, own))
        }
    }

    func testSendingTheInvoice() async throws {
        try await withAccount(paid: true) { paid, draft in
            fill(draft)
            await draft.follow(premium: true, service: paid.service)
            for _ in 0..<50 where draft.message == nil { try await Task.sleep(for: .milliseconds(100)) }
            let message = try XCTUnwrap(draft.message), page = Data(Self.paper.utf8)
            @MainActor func send(_ path: SendSheet.Step..., handedOver: Bool = false) -> some View {
                let desk = SendDesk(message, to: .init(name: "Dirk"), home: "PH")
                if handedOver { desk.handOver() }
                return SendSheet(invoice: OutgoingInvoice(file: InvoicePDF(page, permit: draft.exportPermit), desk: desk), path: path)
                    .environment(paid).environment(draft)
            }
            try await picture("send", send())
            try await picture("send-dark", dark: true, send())
            try await picture("send-large", send().dynamicTypeSize(.accessibility2))
            try await picture("send-message", send(.write(.whatsapp)))
            try await picture("send-message-dark", dark: true, send(.write(.messenger)))
            try await picture("send-ask", send(.ask(.telegram, .telegram)))
            try await picture("send-phone-dark", dark: true, send(.ask(.sms, .phone)))
            try await picture("send-pdf", send(.pdf, handedOver: true))
            try await picture("send-reminders", send(.reminders))
        }
    }

    func testThePaymentMethods() async throws {
        func screen(_ account: NativeAccount) -> some View { NavigationStack { PaymentMethodsScreen() }.environment(account) }
        try await withAccount(paid: true) { paid, _ in
            try await picture("payments", screen(paid))
            try await picture("payments-dark", dark: true, screen(paid))
            try await picture("payment-new", PaymentMethodForm(method: nil) { _ in nil })
            let method = PaymentMethod(name: "GCash", details: "Dirk\n0900 000 0000", code: "https://pay.nasrinai.example/gcash")
            try await picture("payment-edit", PaymentMethodForm(method: method) { _ in nil })
        }
        try await withAccount(paid: false) { free, _ in
            try await picture("payments-free", screen(free))
        }
    }

    func testTheTemplates() async throws {
        let designs = try PremiumCollection.bundled(), page = PaperContent.sample(seller: "NasrinAI Software Development")
        try await withAccount(paid: true) { paid, draft in
            fill(draft)
            await draft.follow(premium: true, service: paid.service)
            @MainActor func shown(_ page: some View, _ account: NativeAccount, _ draft: DraftStore) -> some View {
                NavigationStack { page }.environment(account).environment(draft)
            }
            try await picture("templates", shown(TemplatesView {}, paid, draft))
            try await picture("templates-dark", dark: true, shown(TemplatesView {}, paid, draft))
            try await picture("design", shown(DesignPicker(), paid, draft))
            @MainActor func customise(_ part: CustomiseDesign.Part) -> some View {
                CustomiseDesign(base: designs[0], start: nil, content: page, background: "", logoColours: [], part: part) { _ in nil } onClose: { _ in }
            }
            try await picture("customise", customise(.colours))
            try await picture("customise-text", customise(.text))
            try await picture("customise-side", on: .landscape, customise(.colours))
        }
        try await withAccount(paid: false) { free, own in
            let choices = DesignChoice.all(mine: [], collection: designs)
            try await picture("templates-locked", GeometryReader { space in
                NavigationStack {
                    ScrollView {
                        DesignCarousel(choices: choices, used: choices[0].id, content: page, premium: false, room: space.size, around: 420,
                                       shown: .constant(choices[1].id), use: { _ in })
                    }
                }
            }.environment(free).environment(own))
            try await picture("templates-all", ScrollView {
                DesignGrid(choices: choices, used: choices[0].id, content: page, background: "", premium: true) { _ in }.padding(16)
            })
        }
    }
}
#endif

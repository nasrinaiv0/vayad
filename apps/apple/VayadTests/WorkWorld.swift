#if os(iOS)
import LocalAuthentication
import SwiftUI
import XCTest
@testable import Vayad

extension DraftStore {
    /// The simulator shares a device directory across tests. Stop writers and remove only this synthetic owner's files.
    func closeScreenFixture() {
        PlanStudio.forget(for: owner)
        chats.end()
        cancel()
        XCTAssertNoThrow(try DraftDisk.standard.erasePlan(owner))
    }
}

/// A signed-in account with made-up clients, drafts and plans. Every answer comes from here, and nothing is requested.
@MainActor final class WorkWorld {
    private struct Vault: SessionVault {
        let person: UUID
        let holdsSession = true
        func save(_ session: SavedSession) -> Bool { true }
        func open(_ context: LAContext?) async throws -> SavedSession? { SavedSession(refreshToken: "test", person: person, appleIdentifier: nil) }
        func erase() {}
    }

    nonisolated static let river = "cc000000-0000-4000-8000-000000000001", dirk = "cc000000-0000-4000-8000-000000000002"
    let account: NativeAccount
    let draft: DraftStore
    private var closed = false
    private let suite = "vayad-pictures." + UUID().uuidString

    /// `answers` maps the end of a path to a reply. A path that nobody answers gets the usual made-up reply. `long` gives
    /// one client and one invoice the longest name, number and amount that have to fit.
    init(premium: Bool = true, new: Bool = false, long: Bool = false, answers: [String: String] = [:]) async throws {
        let person = UUID()
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600),
                                         user: .init(id: person, email: nil, factors: nil), refresh_token: "test")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let service = ServiceStub.service { seen in
            let path = seen.request.url?.path ?? "", query = seen.request.url?.query ?? ""
            if let own = answers.first(where: { path.hasSuffix($0.key) }) { return .init(body: own.value) }
            guard let body = Self.reply(path, query, new: new) ?? (new && path.hasPrefix("/rest/") ? "[]" : RoutineWorld.reply(path)) else { return .init(status: 404, body: #"{"detail":"Not here."}"#) }
            return .init(body: long ? Self.grown(body) : body)
        }
        let owed = OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in Data((new ? Self.nothingOwed : long ? Self.grown(Self.owed) : Self.owed).utf8) })
        let notices = NoticeStore(defaults: defaults, fetch: { _ in Data((new ? Self.noAlerts : long ? Self.grown(Self.alerts) : Self.alerts).utf8) })
        account = NativeAccount(service: service, vault: Vault(person: person), slots: AccountSlots(defaults: defaults),
                                checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in premium }),
                                owed: owed, notices: notices)
        await account.resume()
        draft = try XCTUnwrap(account.draft)
        await account.refreshOwed()
        await account.refreshNotices()
    }

    /// Screens use the real device stores. Remove only this fixture's files before opening another account.
    func close() {
        guard !closed else { return }
        closed = true
        draft.closeScreenFixture()
        UserDefaults().removePersistentDomain(forName: suite)
    }

    func screen(_ view: some View) -> some View { sheet(NavigationStack { view }) }

    /// A sheet brings its own title bar.
    func sheet(_ view: some View) -> some View {
        view.environment(account).environment(draft).environment(DeviceAppLock()).environment(\.scenePhase, .active)
    }

    // MARK: Replies

    nonisolated static let longName = "Dirk Alexander van der Westhuizen-Oppenheimer and Partners International Holdings"
    nonisolated static let longNumber = "INV-2026-00000001/PROJECT-A", longAmount = "128500000.00"

    private nonisolated static func grown(_ reply: String) -> String {
        reply.replacingOccurrences(of: ":\"Dirk\"", with: ":\"\(longName)\"").replacingOccurrences(of: "INV-0104", with: longNumber)
            .replacingOccurrences(of: "\"10000.00\"", with: "\"\(longAmount)\"").replacingOccurrences(of: "\"30900.00\"", with: "\"\(longAmount)\"")
    }

    private nonisolated static func reply(_ path: String, _ query: String, new: Bool) -> String? {
        switch path {
        case "/api/v1/personal/summary": new ? #"{"currencies":[],"personal_client_count":0}"# : summary
        case "/rest/v1/business_profiles": new ? "[]" : #"[{"profile":{"use":"business","name":"NasrinAI Software Development"}}]"#
        case "/rest/v1/invoice_drafts": new ? "[]" : drafts
        case "/rest/v1/invoice_draft_snapshots": query.hasPrefix("select=previous") ? "[]" : query.hasPrefix("select=draft_id&") ? whole : words
        case "/rest/v1/workspace_clients": new ? "[]" : query.contains("&id=eq.") || query.contains("&id=in.") ? "[\(dirkCard)]" : clients
        case "/api/v1/personal/invoices": new ? #"{"invoices":[],"next":null}"# : unpaid
        case "/api/v1/personal/clients/" + dirk: page
        default: nil
        }
    }

    nonisolated static func day(_ offset: Int) -> String { Dates.today(Date().addingTimeInterval(Double(offset) * 86_400)) }
    private nonisolated static func draftID(_ n: Int) -> String { "cd000000-0000-4000-8000-00000000000\(n)" }

    private nonisolated static let nothingOwed = #"{"money":[],"clients":[]}"#, noAlerts = #"{"alerts":[],"more":0}"#
    private nonisolated static let summary = #"""
    {"currencies":[{"currency":"PHP","complete_count":9,"legacy_count":0,"provisional_total":"62400.00"}],"personal_client_count":4}
    """#
    private nonisolated static let owed = """
    {"money":[{"currency":"PHP","due":"30900.00","overdue":"4500.00","due_count":4,"overdue_count":1}],
     "clients":[{"id":"\(river)","name":"River Lane Studio","currency":"PHP","due":"6000.00","overdue":"4500.00"},
                {"id":"\(dirk)","name":"Dirk","currency":"PHP","due":"10000.00","overdue":"0.00"}]}
    """
    private nonisolated static let alerts = """
    {"alerts":[
      {"estimate_id":"\(draftID(2))","kind":"overdue","client_id":"\(river)","client_name":"River Lane Studio","number":"INV-0102","currency":"PHP","balance":"4500.00","due_date":"\(day(-5))"},
      {"estimate_id":"\(draftID(4))","kind":"due_today","client_id":"\(dirk)","client_name":"Dirk","number":"INV-0104","currency":"PHP","balance":"10000.00","due_date":"\(day(0))"},
      {"estimate_id":"\(draftID(5))","kind":"due_soon","client_id":null,"client_name":null,"number":"INV-0105","currency":"PHP","balance":"2500.00","due_date":"\(day(2))"}],"more":1}
    """
    private nonisolated static let drafts = "[" + (1...4).map {
        #"{"id":"\#(draftID($0))","currency":"PHP","created_at":"\#(day(-$0))T02:00:00.123456+00:00","items":[{"quantity":"1","unit_price":"5.00"}]}"#
    }.joined(separator: ",") + "]"
    private nonisolated static let words = "[" + [("Haven Interiors", "INV-0105", "12400.00"), ("Dirk", "INV-0104", "10000.00"), ("Kape Norte", "INV-0103", "2500.00")]
        .enumerated().map { #"{"draft_id":"\#(draftID($0 + 1))","client":"\#($1.0)","number":"\#($1.1)","total":"\#($1.2)"}"# }
        .joined(separator: ",") + "]"

    private nonisolated static let whole = "[" + (1...3).map { #"{"draft_id":"\#(draftID($0))"}"# }.joined(separator: ",") + "]"

    /// Two of Dirk's invoices, and one of a client who is not in the list yet.
    private nonisolated static let unpaid = "{\"next\":null,\"invoices\":[" + [
        (1, "INV-0104", "\"\(dirk)\"", "Dirk", 10, "10000.00", "due"), (2, "INV-0101", "\"\(dirk)\"", "Dirk", -1, "4500.00", "overdue"),
        (3, "INV-0103", "null", "Kape Norte", 14, "2800.00", "due"),
    ].map { n, number, client, name, due, amount, state in
        #"{"id":"\#(draftID(n))","root_id":"\#(draftID(n))","number":"\#(number)","client_id":\#(client),"client_name":"\#(name)","issue_date":"\#(day(-14))","#
            + #""due_date":"\#(day(due))","currency":"PHP","total":"\#(amount)","balance":"\#(amount)","state":"\#(state)","saved_at":"\#(day(-14))T02:00:00Z"}"#
    }.joined(separator: ",") + "]}"

    private nonisolated static let dirkCard = """
    {"id":"\(dirk)","name":"Dirk","email":"dirk@example.com","phone":"+639170000001","messenger":"dirk.v","instagram":"","telegram":"dirk_v","channel":"whatsapp","opted_out":false}
    """
    private nonisolated static let clients = "[" + [("Dirk", "dirk@example.com"), ("Haven Interiors", "hello@haven.example"), ("Kape Norte", ""), ("River Lane Studio", "hello@example.com")]
        .enumerated().map { #"{"id":"cc000000-0000-4000-8000-00000000000\#($0 + 2)","name":"\#($1.0)","email":"\#($1.1)"}"# }.joined(separator: ",") + "]"
    private nonisolated static let page = """
    {"id":"\(dirk)","name":"Dirk","email":"dirk@example.com","design":null,"estimate_count":3,
     "money":[{"currency":"PHP","collected":"12500.00","due":"10000.00","overdue":"0.00"}],
     "estimates":[{"id":"\(draftID(4))","number":"INV-0104","issue_date":"\(day(-14))","due_date":"\(day(0))","currency":"PHP","total":"10000.00","balance":"10000.00","state":"due"},
                  {"id":"\(draftID(6))","number":"INV-0098","issue_date":"\(day(-40))","due_date":"\(day(-26))","currency":"PHP","total":"9000.00","balance":"0.00","state":"paid"},
                  {"id":"\(draftID(7))","number":"INV-0091","issue_date":"\(day(-70))","due_date":"\(day(-56))","currency":"PHP","total":"3500.00","balance":"0.00","state":"paid"}],
     "activity":[{"kind":"payment","at":"\(day(-3))T08:00:00Z","label":"INV-0098","currency":"PHP","amount":"9000.00","paid_on":"\(day(-3))","payment_id":"\(draftID(8))"},
                 {"kind":"reminder","at":"\(day(-5))T01:00:00Z","label":"INV-0098"},
                 {"kind":"saved","at":"\(day(-14))T02:00:00Z","label":"INV-0104","currency":"PHP","amount":"10000.00"}]}
    """
}
#endif

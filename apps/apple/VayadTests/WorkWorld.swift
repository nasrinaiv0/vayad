#if os(iOS)
import LocalAuthentication
import SwiftUI
import XCTest
@testable import Vayad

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
    private let suite = "vayad-pictures." + UUID().uuidString

    /// `answers` maps the end of a path to a reply. A path that nobody answers gets the usual made-up reply.
    init(premium: Bool = true, new: Bool = false, answers: [String: String] = [:]) async throws {
        let person = UUID()
        let grant = AccountService.Grant(access_token: "test", expiresAt: Date().addingTimeInterval(600),
                                         user: .init(id: person, email: nil, factors: nil), refresh_token: "test")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let service = ServiceStub.service { seen in
            let path = seen.request.url?.path ?? "", query = seen.request.url?.query ?? ""
            if let own = answers.first(where: { path.hasSuffix($0.key) }) { return .init(body: own.value) }
            guard let body = Self.reply(path, query, new: new) else { return .init(status: 404, body: #"{"detail":"Not here."}"#) }
            return .init(body: body)
        }
        let owed = OwedStore(file: OwedFile(folder: nil), defaults: defaults, fetch: { _ in Data((new ? Self.nothingOwed : Self.owed).utf8) })
        let notices = NoticeStore(defaults: defaults, fetch: { _ in Data((new ? Self.noAlerts : Self.alerts).utf8) })
        account = NativeAccount(service: service, vault: Vault(person: person), slots: AccountSlots(defaults: defaults),
                                checks: .init(renew: { _, _ in grant }, validate: { _, grant in grant }, subscribed: { _, _ in premium }),
                                owed: owed, notices: notices)
        await account.resume()
        draft = try XCTUnwrap(account.draft)
        await account.refreshOwed()
        await account.refreshNotices()
    }

    func close() {
        draft.cancel()
        UserDefaults().removePersistentDomain(forName: suite)
    }

    func screen(_ view: some View) -> some View {
        NavigationStack { view }.environment(account).environment(draft).environment(\.scenePhase, .active)
    }

    // MARK: Replies

    private nonisolated static func reply(_ path: String, _ query: String, new: Bool) -> String? {
        switch path {
        case "/api/v1/personal/summary": new ? #"{"currencies":[],"personal_client_count":0}"# : summary
        case "/rest/v1/business_profiles": new ? "[]" : #"[{"profile":{"use":"business","name":"NasrinAI Software Development"}}]"#
        case "/rest/v1/invoice_drafts": new ? "[]" : drafts
        case "/rest/v1/invoice_draft_snapshots": query.hasPrefix("select=previous") ? "[]" : words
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
      {"estimate_id":"\(draftID(2))","kind":"overdue","client_id":"\(river)","client_name":"River Lane Studio","number":"EST-102","currency":"PHP","balance":"4500.00","due_date":"\(day(-5))"},
      {"estimate_id":"\(draftID(4))","kind":"due_today","client_id":"\(dirk)","client_name":"Dirk","number":"EST-104","currency":"PHP","balance":"10000.00","due_date":"\(day(0))"},
      {"estimate_id":"\(draftID(5))","kind":"due_soon","client_id":null,"client_name":null,"number":"EST-105","currency":"PHP","balance":"2500.00","due_date":"\(day(2))"}],"more":1}
    """
    private nonisolated static let drafts = "[" + (1...4).map {
        #"{"id":"\#(draftID($0))","currency":"PHP","created_at":"\#(day(-$0))T02:00:00.123456+00:00","items":[{"quantity":"1","unit_price":"5.00"}]}"#
    }.joined(separator: ",") + "]"
    private nonisolated static let words = "[" + [("Haven Interiors", "EST-105", "12400.00"), ("Dirk", "EST-104", "10000.00"), ("Kape Norte", "EST-103", "2500.00")]
        .enumerated().map { #"{"draft_id":"\#(draftID($0 + 1))","client":"\#($1.0)","number":"\#($1.1)","total":"\#($1.2)"}"# }
        .joined(separator: ",") + "]"
}
#endif

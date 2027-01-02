import Foundation
import XCTest
@testable import Vayad

/// Synthetic replies for the iPhone and iPad pictures. Use one request and a date on the appropriate side of today.
enum DeletionFixture: Sendable {
    case active, pending, verify, processing, offline

    static let request = UUID(uuidString: "ca000000-0000-4000-8000-000000000002")!

    func answer(now: Date = Date()) -> ServiceStub.Answer {
        switch self {
        case .active:
            return .init(body: #"{"status":"active","request_id":null,"delete_at":null,"can_reactivate":false,"ready":true}"#)
        case .offline:
            return .init(status: 503)
        case .pending, .verify, .processing:
            let status = self == .processing ? "processing" : "pending"
            let deadline = now.addingTimeInterval(self == .processing ? -60 : 30 * 86_400)
            let text = deadline.ISO8601Format(Date.ISO8601FormatStyle(includingFractionalSeconds: true))
            return .init(body: """
            {"status":"\(status)","request_id":"\(Self.request)","delete_at":"\(text)","can_reactivate":\(self == .pending),"ready":true}
            """)
        }
    }
}

/// Every reply comes from ServiceStub. No identity, invoice or request leaves the test.
@MainActor final class AccountDeletionTests: XCTestCase {
    private let owner = UUID(), request = UUID()
    private let suite = "vayad-deletion." + UUID().uuidString
    private var slots: AccountSlots { AccountSlots(defaults: UserDefaults(suiteName: suite)!) }

    override func tearDown() async throws { UserDefaults().removePersistentDomain(forName: suite) }

    private func account(locked: Bool = false, answers: @escaping ServiceStub.Handler = { _ in .init(status: 404) }) -> NativeAccount {
        let person = "{\"id\":\"\(owner)\",\"email\":\"pat@example.test\",\"app_metadata\":{\"providers\":[\"apple\"]}}"
        let service = ServiceStub.service { seen in
            switch seen.request.url?.path {
            case "/auth/v1/token", "/auth/v1/verify":
                return .init(body: "{\"access_token\":\"current\",\"expires_in\":600,\"user\":\(person)}")
            case "/auth/v1/otp": return .init(body: "{}")
            case "/auth/v1/logout": return .init(status: 204)
            case "/auth/v1/user": return .init(body: person)
            case "/api/v1/capabilities":
                return locked ? .init(status: 423) : .init(body: #"{"verified_identity":true,"premium_designs":false}"#)
            default: return try answers(seen)
            }
        }
        return NativeAccount(service: service, vault: NoVault(), slots: slots)
    }

    private func signIn(_ account: NativeAccount) async {
        await account.authenticate("/auth/v1/otp", body: ["email": "pat@example.test"])
        await account.authenticate("/auth/v1/verify", body: ["email": "pat@example.test", "token": "123456", "type": "email"])
    }

    nonisolated private static let active = DeletionFixture.active.answer().body
    nonisolated private static let status = "/rest/v1/rpc/account_deletion_status"
    nonisolated private static let schedule = "/rest/v1/rpc/schedule_account_deletion"
    nonisolated private static let restore = "/rest/v1/rpc/reactivate_account"
    nonisolated private static let history = "/rest/v1/rpc/read_privacy_requests"

    private func pending(allowed: Bool, deadline: String = "2099-01-21T10:00:00.123456+00:00") -> String {
        """
        {"status":"pending","request_id":"\(request)","delete_at":"\(deadline)","can_reactivate":\(allowed),"ready":true}
        """
    }

    func testEachRecoveryPictureUsesTheIntendedStatus() throws {
        let now = Date(timeIntervalSince1970: 1_800_000_000)
        let deadline = now.addingTimeInterval(720 * 3600)
        func decode(_ fixture: DeletionFixture) throws -> AccountDeletion {
            let reply = fixture.answer(now: now)
            XCTAssertEqual(reply.status, 200)
            return try JSONDecoder().decode(AccountDeletion.self, from: Data(reply.body.utf8))
        }
        XCTAssertEqual(try decode(.active), .active(ready: true))
        XCTAssertEqual(try decode(.pending), .pending(request: DeletionFixture.request, deadline: deadline, canReactivate: true))
        XCTAssertEqual(try decode(.verify), .pending(request: DeletionFixture.request, deadline: deadline, canReactivate: false))
        XCTAssertEqual(try decode(.processing), .processing)
        XCTAssertEqual(DeletionFixture.offline.answer().status, 503)
    }

    func testOnlyCompleteConsistentStatusesCanOfferAnAction() throws {
        func decode(_ json: String) throws -> AccountDeletion {
            try JSONDecoder().decode(AccountDeletion.self, from: Data(json.utf8))
        }
        XCTAssertEqual(try decode(Self.active), .active(ready: true))
        let time = try Date("2099-01-21T10:00:00Z", strategy: .iso8601)
        XCTAssertEqual(try decode(pending(allowed: false, deadline: "2099-01-21T10:00:00Z")),
                       .pending(request: request, deadline: time, canReactivate: false))
        guard case .pending(let id, let date, true) = try decode(pending(allowed: true)) else { return XCTFail("No deadline") }
        XCTAssertEqual(id, request)
        XCTAssertEqual(date.timeIntervalSince(time), 0.123456, accuracy: 0.001)
        let waiting = pending(allowed: true)
        for invalid in ["{}", "[]", waiting.replacingOccurrences(of: request.uuidString, with: "other"),
                        waiting.replacingOccurrences(of: "pending", with: "processing"),
                        waiting.replacingOccurrences(of: "pending", with: "unknown"),
                        pending(allowed: true, deadline: "2099-01-21"),
                        Self.active.replacingOccurrences(of: "false", with: "true"),
                        Self.active.replacingOccurrences(of: "active", with: "pending"),
                        Self.active.replacingOccurrences(of: #","ready":true"#, with: "")] {
            XCTAssertThrowsError(try decode(invalid))
        }
    }

    func testOnlyAConfirmedScheduleSignsOutAndClearsThisPersonsRecords() async throws {
        let scheduled = pending(allowed: false)
        let app = account { seen in
            switch seen.request.url?.path {
            case Self.status: return .init(body: Self.active)
            case Self.history: return .init(body: "[]")
            case Self.schedule: return .init(body: scheduled)
            default: return .init(status: 404)
            }
        }
        await signIn(app)
        let grant = try XCTUnwrap(app.grant)
        let other = UUID(), work = DeviceDraft(name: "Other studio")
        defer {
            try? DraftDisk.standard.erase(other)
            try? DraftDisk.standard.erasePlan(other)
            try? ChatDisk.standard.erase(other)
            SetupRecord().forget(other)
        }
        let chat = Chat(messages: [ChatMessage(.person("For the studio"))])
        try DraftDisk.standard.write(work, owner: other)
        for id in [owner, other] {
            try DraftDisk.standard.write(SavedPlan(.first), owner: id)
            try ChatDisk.standard.write([chat], owner: id)
            SetupRecord().finish(id)
        }
        app.draft?.clientName = "One client"
        app.draft?.flush()
        AiConsent.shared.change(to: true, for: owner)
        let desk = DeletionDesk()
        await desk.load(app, grant)
        XCTAssertEqual(desk.status, .active(ready: true))
        XCTAssertNotNil(DraftDisk.standard.read(owner))
        await desk.schedule(app, grant)
        XCTAssertNil(app.grant)
        XCTAssertNil(app.deletionGrant)
        XCTAssertNil(app.draft)
        XCTAssertNotNil(app.deletionNotice)
        XCTAssertTrue(slots.reserve(other, paid: false))
        XCTAssertNil(DraftDisk.standard.read(owner))
        XCTAssertNil(DraftDisk.standard.plan(owner))
        XCTAssertTrue(try ChatDisk.standard.read(owner).isEmpty)
        XCTAssertFalse(SetupRecord().isDone(owner))
        XCTAssertFalse(AiConsent.shared.allows(owner))
        XCTAssertEqual(DraftDisk.standard.read(other), work)
        XCTAssertNotNil(DraftDisk.standard.plan(other))
        XCTAssertEqual(try ChatDisk.standard.read(other).count, 1)
        XCTAssertTrue(SetupRecord().isDone(other))
        let rpc = ServiceStub.requests.filter { $0.request.url?.path.hasPrefix("/rest/") == true }
        XCTAssertEqual(rpc.compactMap { $0.request.url?.path }, [Self.status, Self.history, Self.schedule])
        for call in rpc {
            XCTAssertEqual(call.request.url?.host, AccountService.accounts.host)
            XCTAssertEqual(call.request.httpMethod, "POST")
            XCTAssertEqual(call.token, "Bearer current")
            XCTAssertEqual(call.json?.count, 0)
        }
    }

    func testAppleApprovalIsScopedToOneFreshLogin() async throws {
        let app = account()
        await signIn(app)
        let grant = try XCTUnwrap(app.grant)
        let now = Date()
        let code = Data("one-use".utf8)
        let approval = try XCTUnwrap(AppleDeletionApproval(code, for: grant, now: now))
        XCTAssertEqual(approval.code(for: grant, now: now), code)
        XCTAssertNil(approval.code(for: grant, now: now.addingTimeInterval(300)))
        XCTAssertNil(approval.code(for: grant, now: now.addingTimeInterval(-1)))
        XCTAssertNil(AppleDeletionApproval(nil, for: grant))
        XCTAssertNil(AppleDeletionApproval(Data(), for: grant))
        var other = grant
        other.login = UUID()
        XCTAssertNil(approval.code(for: other, now: now))
        app.logout()
    }

    func testAppleAuthorizationOnlyFollowsAConfirmedRequestAndPrecedesRevocation() async throws {
        for accepted in [true, false] {
            let scheduled = pending(allowed: false)
            let app = account { seen in
                switch seen.request.url?.path {
                case Self.status: return .init(body: Self.active)
                case Self.history: return .init(body: "[]")
                case Self.schedule: return .init(body: scheduled)
                case "/api/v1/account/deletion/apple": return accepted ? .init(body: #"{"status":"confirmed"}"#) : .init(status: 503)
                default: return .init(status: 404)
                }
            }
            await signIn(app)
            let grant = try XCTUnwrap(app.grant)
            let desk = DeletionDesk()
            await desk.load(app, grant)
            let approved = try XCTUnwrap(AppleDeletionApproval(Data("one-use".utf8), for: grant))
            await desk.schedule(app, grant, apple: approved)
            XCTAssertNil(app.grant)
            XCTAssertNil(app.deletionGrant)
            XCTAssertNil(app.draft)
            let notice = try XCTUnwrap(app.deletionNotice)
            XCTAssertTrue(notice.contains("Deletion scheduled"))
            XCTAssertTrue(notice.contains(accepted ? "Apple confirmed" : "disconnect Apple"))
            let calls = ServiceStub.requests
            let sent = try XCTUnwrap(calls.firstIndex { $0.request.url?.path == "/api/v1/account/deletion/apple" })
            let scheduledAt = try XCTUnwrap(calls.firstIndex { $0.request.url?.path == Self.schedule })
            let revoked = try XCTUnwrap(calls.lastIndex { $0.request.url?.path == "/auth/v1/logout" })
            XCTAssertTrue(scheduledAt < sent && sent < revoked)
            XCTAssertEqual(calls[sent].json?["code"] as? String, "one-use")
            XCTAssertEqual(calls[sent].json?["request_id"] as? String, request.uuidString.lowercased())
            XCTAssertEqual(calls[sent].token, "Bearer current")
            XCTAssertEqual(calls.filter { $0.json?["code"] != nil }.count, 1)
        }
    }

    func testLostOrUnconfirmedScheduleRetainsWorkAndNeverSubmitsAManualRequest() async throws {
        for response in [ServiceStub.Answer(status: 503), .init(body: "{}"), .init(body: Self.active)] {
            let app = account { seen in
                switch seen.request.url?.path {
                case Self.status: return .init(body: Self.active)
                case Self.history: return .init(body: "[]")
                case Self.schedule: return response
                default: return .init(status: 404)
                }
            }
            await signIn(app)
            let grant = try XCTUnwrap(app.grant)
            app.draft?.clientName = "Keep this invoice"
            let desk = DeletionDesk()
            await desk.load(app, grant)
            let approved = try XCTUnwrap(AppleDeletionApproval(Data("one-use".utf8), for: grant))
            await desk.schedule(app, grant, apple: approved)
            XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/api/v1/account/deletion/apple" })
            XCTAssertEqual(app.grant?.user.id, owner)
            XCTAssertEqual(app.draft?.clientName, "Keep this invoice")
            XCTAssertNil(app.deletionNotice)
            XCTAssertTrue(desk.answer?.isProblem == true)
            XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/rest/v1/privacy_requests" })
            app.logout()
        }
    }

    func testSuspensionNeverOpensOrReactivatesByItself() async throws {
        let waiting = pending(allowed: false)
        for reply in [waiting, waiting.replacingOccurrences(of: "pending", with: "processing"), "{}", Self.active] {
            let app = account(locked: true) { $0.request.url?.path == Self.status ? .init(body: reply) : .init(status: 404) }
            await signIn(app)
            let grant = try XCTUnwrap(app.deletionGrant)
            let desk = DeletionDesk()
            await desk.load(app, grant)
            await desk.reactivate(app, grant)
            await desk.schedule(app, grant)
            XCTAssertEqual(app.deletionGrant?.user.id, owner)
            XCTAssertNil(app.grant)
            XCTAssertNil(app.draft)
            XCTAssertEqual(desk.failed, reply == "{}")
            XCTAssertEqual(ServiceStub.requests.compactMap { $0.request.url?.path }.filter { $0.hasPrefix("/rest/") }, [Self.status])
            app.endSignIn()
        }
    }

    func testReactivationIsExplicitAndOnlyTrueReturnsToSignIn() async throws {
        let waiting = pending(allowed: true)
        for answer in ["false", "null", #"{"success":true}"#, "true"] {
            let app = account(locked: true) { seen in
                switch seen.request.url?.path {
                case Self.status: return .init(body: waiting)
                case Self.restore: return .init(body: answer)
                default: return .init(status: 404)
                }
            }
            await signIn(app)
            let grant = try XCTUnwrap(app.deletionGrant)
            let desk = DeletionDesk()
            await desk.load(app, grant)
            XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == Self.restore })
            await desk.reactivate(app, grant)
            let calls = ServiceStub.requests.filter { $0.request.url?.path == Self.restore }
            XCTAssertEqual(calls.count, 1)
            XCTAssertEqual(calls.first?.json as? [String: String], ["p_request": request.uuidString.lowercased()])
            XCTAssertEqual(calls.first?.token, "Bearer current")
            XCTAssertEqual(calls.first?.request.httpMethod, "POST")
            XCTAssertNil(app.grant)
            XCTAssertNil(app.draft)
            XCTAssertEqual(app.deletionGrant == nil, answer == "true")
            XCTAssertEqual(app.deletionNotice != nil, answer == "true")
            app.endSignIn()
        }
    }

    func testUnavailableWorkerOrEarlierManualRequestNeverSchedules() async throws {
        let earlier = """
        [{"id":"\(request)","kind":"account_deletion","status":"received","created_at":"2026-12-20T10:00:00Z","due_on":"2027-01-19","on_hold":false}]
        """
        for legacy in [false, true] {
            let status = legacy ? Self.active : Self.active.replacingOccurrences(of: "true", with: "false")
            let app = account { seen in
                switch seen.request.url?.path {
                case Self.status: return .init(body: status)
                case Self.history: return .init(body: legacy ? earlier : "[]")
                default: return .init(status: 404)
                }
            }
            await signIn(app)
            let grant = try XCTUnwrap(app.grant)
            let desk = DeletionDesk()
            await desk.load(app, grant)
            XCTAssertEqual(desk.manual?.id, legacy ? request : nil)
            await desk.schedule(app, grant)
            XCTAssertNotNil(app.grant)
            XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == Self.schedule })
            app.logout()
        }
    }

    func testCapabilityLockOnSignInNeverOpensOrReservesTheWorkspace() async throws {
        let app = account(locked: true)
        await signIn(app)
        let restricted = try XCTUnwrap(app.deletionGrant)
        XCTAssertEqual(restricted.user.id, owner)
        XCTAssertTrue(restricted.user.usesApple)
        XCTAssertTrue(app.deletionOnly)
        XCTAssertFalse(app.needsPlan)
        XCTAssertFalse(app.setupOffered)
        XCTAssertFalse(app.staysSignedIn)
        XCTAssertFalse(app.busy)
        XCTAssertNil(app.grant)
        XCTAssertNil(app.draft)
        XCTAssertTrue(slots.reserve(UUID(), paid: false))
        await app.retryPlan()
        XCTAssertEqual(ServiceStub.requests.compactMap { $0.request.url?.path },
                       ["/auth/v1/otp", "/auth/v1/verify", "/auth/v1/user", "/api/v1/capabilities"])
        app.endSignIn()
    }

    func testEnteringByEmailStillRequiresTheAuthenticator() async throws {
        let factor = UUID()
        let user = """
        {"id":"\(owner)","factors":[{"id":"\(factor)","status":"verified","factor_type":"totp"}]}
        """
        let path = "/auth/v1/factors/" + factor.uuidString.lowercased()
        let service = ServiceStub.service { seen in
            switch seen.request.url?.path {
            case "/auth/v1/otp": return .init(body: "{}")
            case "/auth/v1/user": return .init(body: user)
            case "/auth/v1/verify": return .init(body: "{\"access_token\":\"first\",\"expires_in\":600,\"user\":\(user)}")
            case path + "/challenge": return .init(body: "{\"id\":\"\(UUID())\"}")
            case path + "/verify": return .init(body: "{\"access_token\":\"second\",\"expires_in\":600,\"user\":\(user)}")
            default: return .init(status: 404)
            }
        }
        let app = NativeAccount(service: service, vault: NoVault(), slots: slots)
        app.startDeletion()
        await app.authenticate("/auth/v1/otp", body: ["email": "pat@example.test"])
        await app.authenticate("/auth/v1/verify", body: ["email": "pat@example.test", "token": "123456", "type": "email"])
        XCTAssertTrue(app.needsFactor)
        XCTAssertNil(app.deletionGrant)
        await app.authenticate("/auth/v1/verify", body: ["code": "654321"])
        XCTAssertEqual(app.deletionGrant?.access_token, "second")
        XCTAssertNil(app.grant)
        XCTAssertNil(app.draft)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/api/v1/capabilities" })
        app.endSignIn()
    }

    func testScheduleConfirmationCanFollowAWorkspaceLockButNeverANewLogin() async throws {
        let app = account()
        await signIn(app)
        let initial = try XCTUnwrap(app.grant)
        app.draft?.clientName = "On this device"
        await initial.checkResponse(423)
        XCTAssertNotNil(DraftDisk.standard.read(owner))
        app.deletionScheduled(Date(), for: initial)
        XCTAssertNil(app.deletionGrant)
        XCTAssertNil(DraftDisk.standard.read(owner))
        await signIn(app)
        app.draft?.clientName = "New login"
        app.deletionScheduled(Date(), for: initial)
        XCTAssertNotNil(app.grant)
        XCTAssertEqual(app.draft?.clientName, "New login")
        app.logout()
    }

    func testWorkspaceLockRevokesExportsAndAStaleReplyCannotLockANewerLogin() async throws {
        let app = account { _ in .init(status: 423) }
        await signIn(app)
        let first = try XCTUnwrap(app.grant)
        let permit = try XCTUnwrap(app.draft?.exportPermit)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path.contains("deletion") == true })
        do {
            try await app.service.vayad(.get, "/api/v1/personal/clients", grant: first)
            XCTFail("Suspended accounts cannot load clients")
        } catch { XCTAssertEqual(error as? APIError, .server(423)) }
        XCTAssertEqual(app.deletionGrant?.user.id, owner)
        XCTAssertNil(app.grant)
        XCTAssertFalse(permit.isValid)
        XCTAssertFalse(app.premium)
        app.endSignIn()
        await signIn(app)
        await first.checkResponse(423)
        XCTAssertEqual(app.grant?.user.id, owner)
        XCTAssertNil(app.deletionGrant)
        app.logout()
    }

    func testEnteringAndLeavingDeletionVerificationKeepsLockedWork() async throws {
        let app = account(), other = UUID()
        defer { try? DraftDisk.standard.erase(other) }
        let work = DeviceDraft(name: "Work on this device")
        try DraftDisk.standard.write(work, owner: other)
        app.startDeletion()
        XCTAssertEqual(DraftDisk.standard.read(other), work)
        await app.authenticate("/auth/v1/otp", body: ["email": "pat@example.test"])
        XCTAssertEqual(ServiceStub.requests.first?.json?["create_user"] as? Bool, false)
        await app.authenticate("/auth/v1/verify", body: ["email": "pat@example.test", "token": "123456", "type": "email"])
        let grant = try XCTUnwrap(app.deletionGrant)
        XCTAssertFalse(ServiceStub.requests.contains { $0.request.url?.path == "/api/v1/capabilities" })
        await grant.checkResponse(401)
        XCTAssertNil(app.grant)
        XCTAssertNil(app.deletionGrant)
        XCTAssertEqual(DraftDisk.standard.read(other), work)
    }
}

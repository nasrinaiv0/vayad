import XCTest
@testable import Vayad

final class GoogleSignInTests: XCTestCase {
    private let now = Date()

    private func back(_ query: String) -> URL? { URL(string: GoogleSignInAttempt.callback + query) }

    /// The verifier and the challenge of RFC 7636, appendix B, as the bytes the document lists.
    func testTheChallengeIsWrittenAsTheStandardAsks() {
        let random: [UInt8] = [116, 24, 223, 180, 151, 153, 224, 37, 79, 250, 96, 125, 216, 173, 187, 186,
                               22, 212, 37, 77, 105, 214, 191, 240, 91, 88, 5, 88, 83, 132, 141, 121]
        XCTAssertEqual(GoogleSignInAttempt.encoded(Data(random)), "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
        let hashed: [UInt8] = [19, 211, 30, 150, 26, 26, 216, 236, 47, 22, 177, 12, 76, 152, 46, 8,
                               118, 168, 120, 173, 109, 241, 68, 86, 110, 225, 137, 74, 203, 112, 249, 195]
        XCTAssertEqual(GoogleSignInAttempt.encoded(Data(hashed)), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM")
    }

    func testEveryAttemptHasAVerifierOfItsOwn() {
        var signIn = GoogleSignInAttempt()
        let first = signIn.begin(now: now), second = signIn.begin(now: now)
        XCTAssertNotEqual(first.verifier, second.verifier)
        XCTAssertNotEqual(first.state, second.state)
        let allowed = Set("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_")
        for verifier in [first.verifier, second.verifier] {
            XCTAssertEqual(verifier.count, 43)
            XCTAssertTrue(verifier.allSatisfy(allowed.contains))
        }
    }

    func testOnlyTheNewestAttemptCountsAndOnlyOnce() throws {
        var signIn = GoogleSignInAttempt()
        let first = signIn.begin(now: now), second = signIn.begin(now: now)
        let returned = back("?code=3f2a-synthetic_code")
        XCTAssertNil(signIn.consume(state: first.state, returned: returned, now: now), "An older attempt is refused")
        let body = try XCTUnwrap(signIn.consume(state: second.state, returned: returned, now: now), "The open one goes on")
        XCTAssertEqual(body, ["auth_code": "3f2a-synthetic_code", "code_verifier": second.verifier])
        XCTAssertNil(signIn.consume(state: second.state, returned: returned, now: now), "The verifier goes out once")
    }

    func testACancelledOrLateAttemptLeavesNothing() {
        var signIn = GoogleSignInAttempt()
        let returned = back("?code=synthetic")
        let cancelled = signIn.begin(now: now)
        signIn.cancel(state: cancelled.state)
        XCTAssertNil(signIn.consume(state: cancelled.state, returned: returned, now: now))
        let kept = signIn.begin(now: now)
        signIn.cancel(state: cancelled.state)
        XCTAssertNotNil(signIn.consume(state: kept.state, returned: returned, now: now), "Only its own attempt is cancelled")
        let late = signIn.begin(now: now)
        XCTAssertNil(signIn.consume(state: late.state, returned: returned, now: now.addingTimeInterval(601)))
        _ = signIn.begin(now: now)
        XCTAssertNil(signIn.consume(state: nil, returned: returned, now: now))
    }

    func testAReturnThatIsNotACodeForThisAppIsRefused() {
        let refused: [URL?] = [
            nil,
            back(""),
            back("?code="),
            back("?code=has%20space"),
            back("?code=" + String(repeating: "a", count: 513)),
            back("?code=one&code=two"),
            back("?code&code=synthetic"),
            back("?code=synthetic#access_token=other"),
            back("?code=synthetic&access_token=other"),
            back(":443?code=synthetic"),
            URL(string: "com.nasrinai.vayad://someone@signed-in?code=synthetic"),
            back("?error=access_denied&error_description=The+person+said+no"),
            back("?code=synthetic&error=server_error"),
            back("#access_token=synthetic&refresh_token=synthetic"),
            URL(string: "com.nasrinai.vayad://elsewhere?code=synthetic"),
            URL(string: "com.nasrinai.vayad://signed-in/more?code=synthetic"),
            URL(string: "com.example.other://signed-in?code=synthetic"),
            URL(string: "https://vayad.nasrinai.com/?code=synthetic"),
        ]
        for returned in refused {
            var signIn = GoogleSignInAttempt()
            let request = signIn.begin(now: now)
            XCTAssertNil(signIn.consume(state: request.state, returned: returned, now: now), returned?.absoluteString ?? "nothing")
            XCTAssertNil(signIn.consume(state: request.state, returned: back("?code=synthetic"), now: now), "A refused return ends the attempt")
        }
    }

    func testTheAddressAsksTheAccountServiceForGoogleAndThisApp() throws {
        let address = try XCTUnwrap(GoogleSignInAttempt.address(challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"))
        let parts = try XCTUnwrap(URLComponents(url: address, resolvingAgainstBaseURL: false))
        XCTAssertEqual(parts.scheme, "https")
        XCTAssertEqual(parts.host, AccountService.accounts.host)
        XCTAssertNil(parts.port)
        XCTAssertEqual(parts.path, "/auth/v1/authorize")
        let asked = Dictionary(uniqueKeysWithValues: try XCTUnwrap(parts.queryItems).map { ($0.name, $0.value) })
        XCTAssertEqual(asked, ["provider": "google", "redirect_to": "com.nasrinai.vayad://signed-in",
                               "code_challenge": "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
                               "code_challenge_method": "s256", "prompt": "select_account"])
        XCTAssertTrue(address.absoluteString.contains("redirect_to=com.nasrinai.vayad%3A%2F%2Fsigned-in"), address.absoluteString)
        XCTAssertNil(GoogleSignInAttempt.address(challenge: ""))
        XCTAssertNil(GoogleSignInAttempt.address(challenge: "not a challenge"))
    }

    func testTheReturnAddressIsTheAppsOwn() {
        XCTAssertEqual(GoogleSignInAttempt.callback, "com.nasrinai.vayad://signed-in")
        XCTAssertEqual(URL(string: GoogleSignInAttempt.callback)?.scheme, GoogleSignInAttempt.callbackScheme)
    }

    func testTheMarkIsFourClosedShapesInsideItsBox() {
        XCTAssertEqual(GoogleMarkArt.parts.map(\.colour), ["#4285F4", "#34A853", "#FBBC05", "#EA4335"])
        for part in GoogleMarkArt.parts {
            let steps = SVGPath.steps(part.path)
            XCTAssertEqual(steps.last, .close, part.colour)
            XCTAssertGreaterThan(steps.count, 6, part.colour)
            for step in steps {
                let points: [CGPoint]
                switch step {
                case .move(let to), .line(let to): points = [to]
                case .curve(let one, let two, let to): points = [one, two, to]
                case .close: points = []
                }
                for point in points {
                    XCTAssertTrue((0...GoogleMarkArt.box).contains(point.x) && (0...GoogleMarkArt.box).contains(point.y), "\(part.colour) \(point)")
                }
            }
        }
    }
}

// MARK: The sign-in itself

extension GoogleSignInTests {
    private static let person = "5a0c3f0e-8f5e-4d53-9d6f-2f6a1c9b7e10"

    @Sendable private static func provider(_ seen: ServiceStub.Seen) -> ServiceStub.Answer {
        switch seen.request.url?.path {
        case "/auth/v1/token":
            return .init(body: "{\"access_token\":\"opened\",\"expires_in\":600,\"refresh_token\":\"next\",\"user\":{\"id\":\"\(person)\"}}")
        case "/auth/v1/user": return .init(body: "{\"id\":\"\(person)\"}")
        default: return .init(status: 401)
        }
    }

    @MainActor private func account(_ suite: String) throws -> NativeAccount {
        let slots = AccountSlots(defaults: try XCTUnwrap(UserDefaults(suiteName: suite)))
        return NativeAccount(service: ServiceStub.service(Self.provider), vault: NoVault(), slots: slots, checks: .init(
            renew: { _, _ in throw APIError.server(400) }, validate: { _, grant in grant }, subscribed: { _, _ in false }))
    }

    @MainActor func testTheCodeAndItsVerifierOpenTheAccountOnce() async throws {
        let suite = "vayad-tests." + UUID().uuidString
        defer { UserDefaults().removePersistentDomain(forName: suite) }
        let account = try account(suite)
        let request = account.beginGoogleSignIn()
        await account.completeGoogleSignIn(state: request.state, returned: back("?code=synthetic-code"))
        XCTAssertEqual(account.grant?.access_token, "opened")
        XCTAssertEqual(account.message, "")
        XCTAssertNil(account.appleCredential, "A Google sign-in keeps nothing of Apple")
        let exchange = try XCTUnwrap(ServiceStub.requests.first)
        XCTAssertEqual(exchange.request.url?.path, "/auth/v1/token")
        XCTAssertEqual(exchange.request.url?.query, "grant_type=pkce")
        XCTAssertEqual(exchange.json as? [String: String], ["auth_code": "synthetic-code", "code_verifier": request.verifier])
        XCTAssertEqual(ServiceStub.requests.map(\.request.url?.path), ["/auth/v1/token", "/auth/v1/user"])
        account.logout()
    }

    @MainActor func testARefusedReturnAsksNothingAndSaysSo() async throws {
        let suite = "vayad-tests." + UUID().uuidString
        defer { UserDefaults().removePersistentDomain(forName: suite) }
        let account = try account(suite)
        let old = account.beginGoogleSignIn()
        let request = account.beginGoogleSignIn()
        await account.completeGoogleSignIn(state: old.state, returned: back("?code=synthetic-code"))
        XCTAssertNil(account.grant)
        XCTAssertEqual(account.message, "Google sign-in expired or didn’t finish. Try again.")
        await account.completeGoogleSignIn(state: request.state, returned: back("?error=access_denied"))
        XCTAssertNil(account.grant)
        XCTAssertEqual(account.message, "Google sign-in expired or didn’t finish. Try again.")
        await account.completeGoogleSignIn(state: request.state, returned: back("?code=synthetic-code"))
        XCTAssertNil(account.grant, "A refused return ended the attempt")

        let closed = account.beginGoogleSignIn()
        account.cancelGoogleSignIn(closed.state)
        XCTAssertEqual(account.message, "", "Closing the page is no error")
        XCTAssertTrue(ServiceStub.requests.isEmpty)
    }

    @MainActor func testDeletionNeverStartsFromGoogle() async throws {
        let suite = "vayad-tests." + UUID().uuidString
        defer { UserDefaults().removePersistentDomain(forName: suite) }
        let account = try account(suite)
        let request = account.beginGoogleSignIn()
        account.startDeletion()
        await account.completeGoogleSignIn(state: request.state, returned: back("?code=synthetic-code"))
        XCTAssertNil(account.grant)
        XCTAssertNil(account.deletionGrant)
        XCTAssertTrue(ServiceStub.requests.isEmpty)
    }
}

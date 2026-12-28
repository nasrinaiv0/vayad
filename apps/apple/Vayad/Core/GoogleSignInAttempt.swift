import Foundation

/// One trip to Google's page and back. The account service runs the sign-in with Google and sends this app a
/// one-time code. Only whoever holds the verifier of the same attempt can turn that code into a sign-in (PKCE,
/// RFC 7636), so a code that someone else caught, or one made for another attempt, opens nothing.
struct GoogleSignInAttempt {
    /// The app's own address, which the account service must have on its list of allowed return addresses.
    static let callbackScheme = "com.nasrinai.vayad"
    static let callback = callbackScheme + "://signed-in"

    struct Request {
        /// Names this attempt on this device. The account service never sees it.
        let state = UUID().uuidString
        let verifier: String
        let created: Date
    }
    private var current: Request?

    mutating func begin(now: Date = Date()) -> Request {
        let request = Request(verifier: Self.verifier(), created: now)
        current = request
        return request
    }

    mutating func cancel(state: String) {
        if state == current?.state { current = nil }
    }

    /// What the account service needs to finish, or nil. Whatever came back, this attempt is over afterwards.
    /// The code is only passed on: the service decides what it is worth.
    mutating func consume(state: String?, returned: URL?, now: Date = Date()) -> [String: String]? {
        guard let request = current, request.state == state else { return nil }
        current = nil
        guard (0..<600).contains(now.timeIntervalSince(request.created)), let returned,
              let parts = URLComponents(url: returned, resolvingAgainstBaseURL: false),
              parts.scheme == Self.callbackScheme, parts.host == "signed-in", parts.path.isEmpty,
              let items = parts.queryItems, !items.contains(where: { $0.name.hasPrefix("error") }) else { return nil }
        let codes = items.filter { $0.name == "code" }.compactMap(\.value)
        guard codes.count == 1, let code = codes.first, (1...512).contains(code.count),
              code.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-" || $0 == "_") }) else { return nil }
        return ["auth_code": code, "code_verifier": request.verifier]
    }

    /// Where Google's page opens: the account service, which sends the person on to Google and back to this app.
    static func address(challenge: String, accounts: URL = AccountService.accounts) -> URL? {
        guard challenge.count == 43, challenge.allSatisfy(isUnreserved),
              var parts = URLComponents(url: accounts, resolvingAgainstBaseURL: false) else { return nil }
        parts.path = "/auth/v1/authorize"
        let asked = [("provider", "google"), ("redirect_to", callback), ("code_challenge", challenge),
                     ("code_challenge_method", "s256"), ("prompt", "select_account")]
        // URLComponents leaves ":" and "/" as they are, and a return address must arrive as one value.
        var plain = CharacterSet.alphanumerics
        plain.insert(charactersIn: "-._~")
        parts.percentEncodedQuery = asked.compactMap { name, value in
            value.addingPercentEncoding(withAllowedCharacters: plain).map { name + "=" + $0 }
        }.joined(separator: "&")
        return parts.url
    }

    /// Base64 as RFC 7636 writes it: "-" and "_", and no "=" at the end.
    static func encoded(_ bytes: Data) -> String {
        bytes.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    /// 256 random bits from the system, as the standard recommends.
    private static func verifier() -> String {
        var source = SystemRandomNumberGenerator()
        return encoded(Data((0..<32).map { _ in UInt8.random(in: .min ... .max, using: &source) }))
    }

    private static func isUnreserved(_ letter: Character) -> Bool {
        letter.isASCII && (letter.isLetter || letter.isNumber || letter == "-" || letter == "_")
    }
}

/// Google's mark in a box of 24, the same four paths as `GoogleMark` in the web app.
enum GoogleMarkArt {
    static let box: Double = 24
    static let parts: [(colour: String, path: String)] = [
        ("#4285F4", "M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1z"),
        ("#34A853", "M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84A11 11 0 0 0 12 23z"),
        ("#FBBC05", "M5.84 14.1A6.6 6.6 0 0 1 5.5 12c0-.73.13-1.44.34-2.1V7.06H2.18A11 11 0 0 0 1 12c0 1.78.43 3.45 1.18 4.94l3.66-2.84z"),
        ("#EA4335", "M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1A11 11 0 0 0 2.18 7.06l3.66 2.84C6.71 7.31 9.14 5.38 12 5.38z"),
    ]
}

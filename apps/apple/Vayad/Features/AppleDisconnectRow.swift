import AuthenticationServices
import SwiftUI

/// Lets someone who signs in with Apple approve disconnecting it when their account is deleted.
/// The deletion request stands either way, so every failure offers Apple's own settings instead.
struct AppleDisconnectRow: View {
    let request: UUID
    let grant: AccountService.Grant
    let service: AccountService
    let validSession: () -> Bool
    @Environment(\.colorScheme) private var scheme
    @State private var phase = Phase.ready
    @State private var attempt: String?

    private enum Phase: Equatable { case ready, sending, confirmed, retry, otherAccount, manual }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            switch phase {
            case .confirmed:
                SettingsAnswerLine(answer: SettingsAnswer(words: String(localized: "Apple confirmed. We will remove Vayad from your Apple Account when we delete your account.")))
            case .sending:
                ProgressView("Checking with Apple…")
            case .manual:
                SettingsText("You sign in with Apple. After we email you that your account is deleted, open your Apple Account settings, choose Sign in with Apple and remove Vayad.")
            case .ready:
                SettingsText("You sign in with Apple. Confirm with Apple now, and we remove Vayad from your Apple Account when we delete your account.")
                button
            case .retry:
                SettingsAnswerLine(answer: SettingsAnswer(words: String(localized: "Apple didn’t confirm. Try again."), isProblem: true))
                button
            case .otherAccount:
                SettingsAnswerLine(answer: SettingsAnswer(words: String(localized: "That is another Apple Account. Use the one you sign in to Vayad with."), isProblem: true))
                button
            }
        }
        .padding(.vertical, 4)
    }

    private var button: some View {
        SignInWithAppleButton(.continue) { sheet in
            let state = UUID().uuidString
            attempt = state
            sheet.state = state
            sheet.requestedScopes = []
        } onCompletion: { result in
            let expected = attempt
            attempt = nil
            switch result {
            case .success(let authorization):
                guard let apple = authorization.credential as? ASAuthorizationAppleIDCredential,
                      expected != nil, apple.state == expected else {
                    phase = .retry
                    return
                }
                let code = apple.authorizationCode
                Task { await confirm(code) }
            case .failure(let error):
                if (error as? ASAuthorizationError)?.code != .canceled { phase = .retry }
            }
        }
        .signInWithAppleButtonStyle(scheme == .dark ? .white : .black)
        .frame(height: Look.control).clipShape(Capsule())
    }

    @MainActor private func confirm(_ code: Data?) async {
        guard validSession(), phase != .sending else { return }
        phase = .sending
        do {
            try await service.confirmAppleDeletion(request: request, code: code, grant: grant)
            phase = .confirmed
        } catch let error as APIError where [404, 405, 503].contains(error.status) {
            phase = .manual
        } catch let error as APIError where error.status == 409 {
            phase = .otherAccount
        } catch {
            phase = .retry
        }
    }
}

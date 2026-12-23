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

    private enum Phase: Equatable { case ready, sending, confirmed, retry, manual }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            switch phase {
            case .confirmed:
                Text("Apple will be disconnected when your account is deleted.")
            case .sending:
                ProgressView("Confirming with Apple…")
            case .manual:
                Text("Vayad can’t disconnect Apple for you right now. After your account is deleted, open your Apple Account settings, choose Sign in with Apple and remove Vayad.")
            case .ready, .retry:
                Text(phase == .retry
                     ? "That didn’t go through. Try again with the Apple Account you use for Vayad."
                     : "Confirm with Apple so we can disconnect it when your account is deleted.")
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
                .frame(height: 44)
            }
        }
        .font(.footnote)
    }

    @MainActor private func confirm(_ code: Data?) async {
        guard validSession(), phase != .sending else { return }
        phase = .sending
        do {
            try await service.confirmAppleDeletion(request: request, code: code, grant: grant)
            phase = .confirmed
        } catch APIError.server(let status) where [404, 405, 503].contains(status) {
            phase = .manual
        } catch {
            phase = .retry
        }
    }
}

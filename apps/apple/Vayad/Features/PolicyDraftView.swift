import SwiftUI

struct PolicyDraftView: View {
    enum Document: String, Identifiable {
        var id: String { rawValue }
        case terms = "terms-of-service"
        case privacy = "privacy-policy"
        case retention
    }

    private struct Policy: Decodable {
        struct Passage: Decodable, Hashable {
            let heading: String
            let body: String
        }
        let status: String
        let version: String
        let sections: [Passage]
    }

    let document: Document
    @State private var state: LoadState<Policy> = .loading
    @State private var attempt = 0

    var body: some View {
        Form {
            switch state {
            case .loading:
                ProgressView("Loading policy draft…")
            case .ready(let policy):
                Section {
                    Text("Draft for review").font(.headline)
                    Text("Version \(policy.version). Pending approval.").foregroundStyle(.secondary)
                }
                ForEach(policy.sections, id: \.self) { passage in
                    Section(passage.heading) { Text(passage.body).textSelection(.enabled) }
                }
            case .failed(let message):
                Text(message)
                Button("Try again") { attempt += 1 }
                    .buttonStyle(VayadActionStyle())
            case .empty:
                Text("This policy draft is unavailable.")
            }
        }
        .formStyle(.grouped)
        .task(id: attempt) {
            state = .loading
            do {
                let policy: Policy = try await APIClient.live.get("/api/v1/settings/policies/\(document.rawValue)")
                guard !Task.isCancelled else { return }
                state = policy.status == "review-draft" ? .ready(policy) : .empty
            } catch {
                if !Task.isCancelled { state = .failed("This policy draft could not be loaded.") }
            }
        }
    }
}

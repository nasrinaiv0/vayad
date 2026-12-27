import SwiftUI

extension View {
    /// Puts the draft in `request` into the editor and calls `onOpen`. An open draft is saved in the account first.
    /// When that can't be done, the person is asked, so nothing gets lost by accident.
    ///
    ///     .startsDraft($start) { sheet = .editor }
    func startsDraft(_ request: Binding<DraftStart?>, onOpen: @escaping () -> Void) -> some View {
        modifier(DraftSwitch(request: request, onOpen: onOpen))
    }
}

private struct DraftSwitch: ViewModifier {
    @Binding var request: DraftStart?
    let onOpen: () -> Void
    @Environment(DraftStore.self) private var draft
    @Environment(NativeAccount.self) private var account
    @State private var question: DraftStart?
    @State private var working = false
    @State private var problem = ""

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .bottom) { if working { progress } }
            .onChange(of: request, initial: true) { _, next in
                guard let next else { return }
                request = nil
                Task { await prepare(next) }
            }
            .alert(question?.opensSaved == true ? "Open this saved invoice?" : "Start a new invoice?", isPresented: asking, presenting: question) { next in
                Button("Keep this invoice", role: .cancel) {}
                Button(next.opensSaved ? "Open invoice" : "Start new invoice", role: .destructive) { Task { await start(next) } }
            } message: { _ in
                if account.premium {
                    Text("This replaces the invoice you are writing. Your saved invoices stay in the list.")
                } else {
                    Text("This replaces the invoice on this device. Download the PDF first to keep a copy.")
                }
            }
            .alert("The invoice didn’t open", isPresented: failed) { Button("Close", role: .cancel) {} } message: { Text(problem) }
    }

    private var asking: Binding<Bool> { Binding(get: { question != nil }, set: { if !$0 { question = nil } }) }
    private var failed: Binding<Bool> { Binding(get: { !problem.isEmpty }, set: { if !$0 { problem = "" } }) }

    private var progress: some View {
        HStack(spacing: 10) {
            ProgressView()
            Text("Opening your invoice…").vayadFont(.callout, .medium)
        }
        .padding(.horizontal, 18).padding(.vertical, 12)
        .vayadReadingGlass()
        .padding(.bottom, 16)
        .accessibilityElement(children: .combine)
    }

    private func prepare(_ next: DraftStart) async {
        if await draft.makesRoom() { await start(next) } else { question = next }
    }

    private func start(_ next: DraftStart) async {
        working = true
        defer { working = false }
        do {
            try await draft.start(next)
            onOpen()
        } catch is CancellationError {
        } catch { problem = APIError.draftWords(error) }
    }
}

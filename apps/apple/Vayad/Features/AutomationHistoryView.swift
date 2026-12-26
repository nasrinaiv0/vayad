import SwiftUI

/// What the schedules made, newest first.
struct AutomationHistoryView: View {
    @Environment(NativeAccount.self) private var account
    @State private var runs = LoadState<[RecurringRun]>.loading

    var body: some View {
        CardPage {
            switch runs {
            case .loading: LoadingRows(label: "Loading recurring draft history").card()
            case .failed(let message): ErrorState(message: message, retry: load).card()
            case .empty: EmptyState("No recurring drafts yet", text: "Drafts your schedules create are listed here.").card()
            case .ready(let rows):
                Text("Your 30 most recent recurring drafts are listed here. Review them in Invoices.")
                    .vayadFont(.footnote).foregroundStyle(Look.muted).padding(.horizontal, 4)
                CardRows(rows: rows) { run in
                    VayadRow(Text("Recurring draft created"), detail: Text(verbatim: run.created + "\n" + run.scheduled), icon: .invoice)
                }
                .card()
            }
        }
        .innerPage("Automation history")
        .task { await load() }
        .refreshable { await load() }
    }

    private func load() async {
        guard let grant = account.grant else { return }
        if case .failed = runs { runs = .loading }
        do {
            let found = try await account.service.recurringRuns(grant)
            if !Task.isCancelled { runs = found.isEmpty ? .empty : .ready(found) }
        } catch {
            guard !Task.isCancelled else { return }
            if case .ready = runs { return }
            runs = .failed(String(localized: "Recurring draft history could not be loaded."))
        }
    }
}

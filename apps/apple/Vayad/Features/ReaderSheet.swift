import SwiftUI

/// A document or the Help Center, opened before or beside signing in.
struct ReaderSheet: View {
    let document: PolicyDraftView.Document
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            PolicyDraftView(document: document, isRoot: true)
                .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        #if os(macOS)
        .frame(minWidth: 500, minHeight: 580)
        #endif
    }
}

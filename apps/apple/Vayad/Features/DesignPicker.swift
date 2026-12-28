import SwiftUI

/// The look of this invoice, chosen from pages that already show its client and items.
struct DesignPicker: View {
    @Environment(NativeAccount.self) private var account
    @Environment(DraftStore.self) private var draft
    @Environment(\.dismiss) private var dismiss
    @State private var shown: DesignChoice.ID?
    @State private var room = CGSize.zero
    /// The look the page opened with. The picture behind a page belongs to its design, so they return together.
    @State private var first: DraftContent.Presentation?

    var body: some View {
        let look = draft.printed.look, choices = DesignChoice.all(mine: [look.design, first?.design], collection: draft.designs)
        // An old draft can wear a design of an earlier collection, which isn't in this row.
        let used = look.catalog_template == nil ? choices[choices.place(of: look.design)].id : nil
        ScrollView {
            if room != .zero {
                DesignCarousel(choices: choices, used: used, content: draft.paper, background: look.background ?? "", premium: account.premium, room: room, around: 330,
                               shown: $shown, use: use)
                    .padding(.vertical, 16)
            }
        }
        .background(Look.canvas)
        .innerPage("Design")
        .onGeometryChange(for: CGSize.self) { space in
            CGSize(width: space.size.width, height: space.size.height + space.safeAreaInsets.top + space.safeAreaInsets.bottom)
        } action: { room = $0 }
        .clearOfFold()
        .onAppear {
            guard first == nil else { return }
            first = look
            shown = used ?? choices.first?.id
        }
    }

    private func use(_ choice: DesignChoice) {
        let returns = choice.design != nil && choice.design == first?.design
        draft.fields.wear(choice.design, background: returns ? first?.background : nil)
        dismiss()
    }
}

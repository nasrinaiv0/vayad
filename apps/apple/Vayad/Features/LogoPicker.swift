import PhotosUI
import SwiftUI

/// Every invoice carries a mark: the person's logo, or their name when they have none.
struct LogoPicker: View {
    @Binding var logo: InvoiceLogo?
    @State private var choice: PhotosPickerItem?
    @State private var problem = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                if let logo {
                    Image(decorative: logo.image, scale: 1).resizable().scaledToFit()
                        .frame(width: 44, height: 44)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                }
                PhotosPicker(selection: $choice, matching: .images) {
                    Label(logo == nil ? "Add your logo" : "Change logo", systemImage: "photo.badge.plus")
                        .frame(minHeight: 44)
                }
                if logo != nil {
                    Spacer(minLength: 0)
                    Button(role: .destructive) { logo = nil; choice = nil } label: {
                        Label("Remove logo", systemImage: "trash").labelStyle(.iconOnly)
                            .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle())
                    }
                }
            }
            .buttonStyle(.borderless).tint(Color.primary)
            if !problem.isEmpty { Text(problem).font(.footnote).foregroundStyle(.red) }
        }
        .task(id: choice) {
            guard let choice else { return }
            problem = ""
            let data = try? await choice.loadTransferable(type: Data.self)
            guard !Task.isCancelled else { return }
            if let data, let prepared = InvoiceLogo(data) { logo = prepared }
            else { problem = "This picture can't be used. Try a simpler logo." }
        }
    }
}

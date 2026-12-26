import PhotosUI
import SwiftUI

/// Every invoice carries a mark: the person's logo, or their name when they have none.
struct LogoPicker: View {
    @Binding var logo: InvoiceLogo?
    @State private var choice: PhotosPickerItem?
    @State private var problem = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Beside {
                HStack(spacing: Look.gap) {
                    if let logo {
                        Image(decorative: logo.image, scale: 1).resizable().scaledToFit()
                            .frame(width: Look.control, height: Look.control)
                            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    PhotosPicker(selection: $choice, matching: .images) {
                        Label(logo == nil ? "Add your logo" : "Change logo", icon: .imageAdd)
                            .vayadFont(.callout, .semibold).frame(minHeight: Look.control)
                    }
                }
            } trailing: {
                if logo != nil {
                    IconButton("Remove logo", icon: .trash) { logo = nil; choice = nil }.foregroundStyle(Look.late)
                }
            }
            // One button of a form row must not press the other one.
            .buttonStyle(.borderless).tint(Look.ink)
            if !problem.isEmpty { Text(verbatim: problem).vayadFont(.footnote).foregroundStyle(Look.late) }
        }
        .task(id: choice) {
            guard let choice else { return }
            problem = ""
            let data = try? await choice.loadTransferable(type: Data.self)
            guard !Task.isCancelled else { return }
            if let data, let prepared = InvoiceLogo(data) { logo = prepared }
            else { problem = String(localized: "This picture can't be used. Try a simpler logo.") }
        }
    }
}

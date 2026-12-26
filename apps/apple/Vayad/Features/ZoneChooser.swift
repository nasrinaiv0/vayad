import SwiftUI

/// Every time zone this device knows, with the common business ones first.
struct ZoneChooser: View {
    @Binding var zone: String
    @State private var search = ""
    @Environment(\.dismiss) private var dismiss

    private static let common = ["Asia/Manila", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Europe/London", "America/New_York", "America/Los_Angeles", "UTC"]
    private static let all = common + TimeZone.knownTimeZoneIdentifiers.filter { !common.contains($0) }

    private var shown: [String] {
        let words = search.trimmingCharacters(in: .whitespaces).replacingOccurrences(of: " ", with: "_")
        return words.isEmpty ? Self.all : Self.all.filter { $0.localizedCaseInsensitiveContains(words) }
    }

    var body: some View {
        List {
            ForEach(shown, id: \.self) { name in
                Button {
                    zone = name
                    dismiss()
                } label: {
                    HStack {
                        Text(verbatim: name.replacingOccurrences(of: "_", with: " ")).vayadFont(.body).foregroundStyle(Look.ink)
                        Spacer()
                        if name == zone { VayadIcon(.check, size: 18).foregroundStyle(Look.link) }
                    }
                    .frame(minHeight: Look.control).contentShape(Rectangle())
                }
                .accessibilityAddTraits(name == zone ? .isSelected : [])
            }
            .listRowBackground(Look.surface)
            if shown.isEmpty {
                EmptyState("No time zone matches", text: "Try a city, such as Manila.", button: "Clear search") { search = "" }.listRowBackground(Color.clear)
            }
        }
        .searchPage($search, "Search time zones")
        .innerPage("Time zone")
    }
}

import SwiftUI

/// One native reader for the same five documents shipped on the web.
struct PolicyDraftView: View {
    enum Document: String, Identifiable {
        var id: String { rawValue }
        case terms = "terms-of-service"
        case privacy = "privacy-policy"
        case retention
        case help = "support"
        case deletion = "delete-account"

        var isPolicy: Bool { self != .help && self != .deletion }
        var title: String {
            switch self {
            case .terms: "Terms of Service"
            case .privacy: "Privacy Policy"
            case .retention: "Data retention policy"
            case .help: "Help Center"
            case .deletion: "Delete account"
            }
        }
    }

    @State private var selection: Document
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.colorScheme) private var scheme
    @Environment(\.accessibilityReduceTransparency) private var opaque
    private var dark: Bool { scheme == .dark }
    private var accent: Color { dark ? .mint : Color(red: 0.02, green: 0.39, blue: 0.47) }

    init(document: Document) { _selection = State(initialValue: document) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                heading
                if selection.isPolicy {
                    let picker = Picker("Document", selection: $selection) {
                        Text("Terms").tag(Document.terms)
                        Text("Privacy").tag(Document.privacy)
                        Text("Retention").tag(Document.retention)
                    }
                    Group {
                        if size.isAccessibilitySize {
                            picker.pickerStyle(.menu)
                        } else {
                            picker.pickerStyle(.segmented).labelsHidden()
                        }
                    }
                    .padding(5)
                    .background(card, in: RoundedRectangle(cornerRadius: 16))
                }
                if let page = ReaderPage.bundled?[selection.rawValue], !page.sections.isEmpty {
                    ForEach(Array(page.sections.enumerated()), id: \.offset) { index, section in
                        VStack(alignment: .leading, spacing: 10) {
                            Text(selection == .help ? section.heading : "\(index + 1). \(section.heading)")
                                .font(.headline)
                                .accessibilityAddTraits(.isHeader)
                            Text(links(section.body))
                                .font(.subheadline)
                                .lineSpacing(4)
                                .textSelection(.enabled)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(18)
                        .background(card, in: RoundedRectangle(cornerRadius: 20, style: .continuous))
                    }
                    if let version = page.version {
                        Text("Version \(version)").font(.caption).foregroundStyle(.secondary)
                    }
                } else {
                    Text("This copy could not be opened. Contact NasrinAI for a copy.")
                }
                Link("support@nasrinai.com", destination: URL(string: "mailto:support@nasrinai.com")!)
                    .frame(minHeight: 44)
                if !selection.isPolicy {
                    NavigationLink("Privacy Policy") { PolicyDraftView(document: .privacy) }
                        .frame(minHeight: 44)
                }
            }
            .padding(16)
            .frame(maxWidth: 760)
            .frame(maxWidth: .infinity)
        }
        .id(selection)
        .tint(accent)
        .background {
            ZStack(alignment: .top) {
                LinearGradient(colors: dark ? [Color(red: 0.03, green: 0.21, blue: 0.27), .black, .black] :
                    [Color(red: 0.55, green: 0.81, blue: 0.95), Color(red: 0.92, green: 0.93, blue: 1), .white],
                    startPoint: .top, endPoint: .bottom)
                if !opaque {
                    RadialGradient(colors: [.cyan.opacity(0.38), .clear],
                                   center: .topTrailing, startRadius: 0, endRadius: 320)
                    RadialGradient(colors: [.purple.opacity(0.21), .clear],
                                   center: .topLeading, startRadius: 0, endRadius: 240)
                }
            }.ignoresSafeArea()
        }
        .navigationTitle(selection.title)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }

    private var card: Color {
        (dark ? Color(red: 0.07, green: 0.09, blue: 0.12) : Color.white).opacity(opaque ? 1 : 0.94)
    }

    private var heading: some View {
        let layout = size.isAccessibilitySize ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8)) :
            AnyLayout(HStackLayout(spacing: 12))
        return layout {
            if selection == .help {
                Image("VayadFox").resizable().scaledToFit().frame(width: 66).accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 7) {
                Text(selection == .help ? "VAYAD · HELP & SUPPORT" : "VAYAD · IMPORTANT INFORMATION")
                    .font(.caption2.bold()).tracking(1).foregroundStyle(accent)
                Text(selection.title).font(.title2.bold()).accessibilityAddTraits(.isHeader)
                Text(selection.isPolicy ? "Updated 23 December 2026" :
                        selection == .help ? "Drafts, reminders and your data" : "How to submit and track a request")
                    .font(.footnote).foregroundStyle(.secondary)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            if selection != .help && !size.isAccessibilitySize {
                VayadMark().frame(width: 42, height: 42)
            }
        }
        .padding(18)
        .background(card, in: RoundedRectangle(cornerRadius: 22, style: .continuous))
    }

    private func links(_ body: String) -> AttributedString {
        var text = AttributedString(body)
        for address in ["support@nasrinai.com", "dpo@nasrinai.com"] {
            if let range = text.range(of: address) {
                text[range].link = URL(string: "mailto:" + address)
                text[range].underlineStyle = .single
            }
        }
        return text
    }
}

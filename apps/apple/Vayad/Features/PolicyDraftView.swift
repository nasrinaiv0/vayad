import SwiftUI

/// One native reader for the same five documents shipped on the web. Opening one never needs an account or a connection.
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
            case .terms: String(localized: "Terms of Service")
            case .privacy: String(localized: "Privacy Policy")
            case .retention: String(localized: "Data retention policy")
            case .help: String(localized: "Help Center")
            case .deletion: String(localized: "Delete account")
            }
        }
    }

    /// The first page of a sheet has no way back.
    private let isRoot: Bool
    @State private var selection: Document

    init(document: Document, isRoot: Bool = false) {
        self.isRoot = isRoot
        _selection = State(initialValue: document)
    }

    var body: some View {
        Group {
            if selection == .help {
                HelpCenter()
            } else {
                PolicyPage(selection: $selection).id(selection)
            }
        }
        .modifier(ReaderBar(title: selection.title, isRoot: isRoot))
    }
}

private struct ReaderBar: ViewModifier {
    let title: String
    let isRoot: Bool

    func body(content: Content) -> some View {
        if isRoot { content.sheetTitle(Text(verbatim: title)) } else { content.innerPage(verbatim: title) }
    }
}

/// A new document starts at its top with its contents closed.
private struct PolicyPage: View {
    @Binding var selection: PolicyDraftView.Document
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var showsContents = false
    @AccessibilityFocusState private var focused: Place?

    /// Where a jump goes. The rows of the contents have plain numbers, so a jump can't stop at one of them.
    private enum Place: Hashable { case contents, section(Int) }

    private var page: ReaderPage? { ReaderPage.bundled?[selection.rawValue] }

    var body: some View {
        ScrollViewReader { reader in
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    if let page, !page.sections.isEmpty {
                        ReadingTitle(title: page.title, version: page.version)
                        if selection.isPolicy { documents }
                        index(page, reader).id(Place.contents)
                        ForEach(Array(page.sections.enumerated()), id: \.offset) { number, section in card(number, section).id(Place.section(number)) }
                        end(page, reader)
                    } else {
                        ErrorState(message: String(localized: "This copy can’t be opened. Write to support@nasrinai.com and we will send you one."))
                    }
                }
                .padding(16).frame(maxWidth: 760).frame(maxWidth: .infinity)
            }
        }
        .background(Look.canvas)
    }

    @ViewBuilder private var documents: some View {
        let picker = Picker("Document", selection: $selection) {
            Text("Terms").tag(PolicyDraftView.Document.terms)
            Text("Privacy").tag(PolicyDraftView.Document.privacy)
            Text("Retention").tag(PolicyDraftView.Document.retention)
        }
        if size.isAccessibilitySize { picker.pickerStyle(.menu) } else { picker.pickerStyle(.segmented).labelsHidden() }
    }

    private func index(_ page: ReaderPage, _ reader: ScrollViewProxy) -> some View {
        DisclosureGroup(isExpanded: $showsContents) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(page.sections.enumerated()), id: \.offset) { number, section in
                    Button { go(to: .section(number), reader) } label: {
                        Text(verbatim: section.heading).multilineTextAlignment(.leading)
                            .frame(maxWidth: .infinity, minHeight: Look.control, alignment: .leading).contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).vayadFont(.callout).foregroundStyle(Look.link)
                }
            }
            .padding(.top, 6)
        } label: {
            Text("On this page").vayadFont(.body, .semibold).foregroundStyle(Look.ink).frame(minHeight: 28)
        }
        .tint(Look.muted)
        .accessibilityFocused($focused, equals: .contents)
        .card()
    }

    private func card(_ number: Int, _ section: ReaderPage.Section) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            Text(verbatim: "\(number + 1). \(section.heading)").vayadFont(.headline, .semibold).foregroundStyle(Look.ink)
                .accessibilityAddTraits(.isHeader).accessibilityFocused($focused, equals: .section(number))
            ReadingBody(text: section.body)
        }
        .card()
    }

    private func end(_ page: ReaderPage, _ reader: ScrollViewProxy) -> some View {
        VStack(spacing: 4) {
            if let version = page.version { Text("Version \(version)").vayadFont(.footnote).foregroundStyle(Look.muted) }
            NavigationLink { PolicyDraftView(document: selection.isPolicy ? .deletion : .privacy) } label: {
                Text(selection.isPolicy ? "Account deletion" : "Privacy Policy").frame(minHeight: Look.control)
            }
            Button { go(to: .contents, reader) } label: { Text("Back to contents").frame(minHeight: Look.control) }
        }
        .buttonStyle(.plain).vayadFont(.callout, .semibold).foregroundStyle(Look.link)
        .frame(maxWidth: .infinity)
    }

    private func go(to place: Place, _ reader: ScrollViewProxy) {
        withAnimation(reduceMotion ? nil : .smooth(duration: 0.35)) { reader.scrollTo(place, anchor: .top) }
        focused = place
    }
}

import SwiftUI

/// How something is doing. The words always say it too, so the colour is never the only sign.
enum Tone {
    case neutral, accent, paid, due, late, sent

    var ink: Color {
        switch self {
        case .neutral: Look.inkSoft
        case .accent: Look.onAccent
        case .paid: Look.paid
        case .due: Look.due
        case .late: Look.late
        case .sent: Look.sent
        }
    }

    var fill: Color {
        switch self {
        case .neutral: Look.raised
        case .accent: Look.accent
        case .paid: Look.paidFill
        case .due: Look.dueFill
        case .late: Look.lateFill
        case .sent: Look.sentFill
        }
    }
}

/// The square with an icon at the start of a row.
struct IconTile: View {
    private let icon: VayadIcon.Name
    private let tone: Tone

    init(_ icon: VayadIcon.Name, tone: Tone = .neutral) {
        self.icon = icon
        self.tone = tone
    }

    var body: some View {
        VayadIcon(icon, size: 21)
            .foregroundStyle(tone.ink)
            .padding(9.5)
            .background(tone.fill, in: RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
            // The words need the room at the largest sizes, not the picture.
            .dynamicTypeSize(...DynamicTypeSize.accessibility1)
    }
}

/// One line of a list: an icon, a name, a detail, and an amount or a chip at the end. Inside a NavigationLink in a
/// List the system adds the arrow. In a card, ask for it with `opens`.
///
///     VayadRow("Email", detail: "Not available yet", icon: .mail)
///     VayadRow(verbatim: client.name, detail: client.email, icon: .person, opens: true) { Text(verbatim: owed) }
struct VayadRow<Trailing: View>: View {
    private let title: Text
    private let detail: Text?
    private let icon: VayadIcon.Name?
    private let tone: Tone
    private let opens: Bool
    private let trailing: () -> Trailing
    @Environment(\.dynamicTypeSize) private var typeSize
    /// The words may wrap. With less room than this beside the amount, the amount goes below them.
    @ScaledMetric(relativeTo: .body) private var leastWords: CGFloat = 110

    /// For the app's own words, which are looked up in the translations.
    init(_ title: LocalizedStringKey, detail: LocalizedStringKey? = nil, icon: VayadIcon.Name? = nil, tone: Tone = .neutral,
         opens: Bool = false, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.init(Text(title), detail: detail.map { Text($0) }, icon: icon, tone: tone, opens: opens, trailing: trailing)
    }

    /// For the person's own words, such as a client's name. An empty detail takes no room.
    init(verbatim title: String, detail: String? = nil, icon: VayadIcon.Name? = nil, tone: Tone = .neutral,
         opens: Bool = false, @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.init(Text(verbatim: title), detail: detail.flatMap { $0.isEmpty ? nil : Text(verbatim: $0) }, icon: icon, tone: tone, opens: opens, trailing: trailing)
    }

    init(_ title: Text, detail: Text? = nil, icon: VayadIcon.Name? = nil, tone: Tone = .neutral, opens: Bool = false,
         @ViewBuilder trailing: @escaping () -> Trailing = { EmptyView() }) {
        self.title = title
        self.detail = detail
        self.icon = icon
        self.tone = tone
        self.opens = opens
        self.trailing = trailing
    }

    var body: some View {
        HStack(spacing: Look.gap) {
            if let icon { IconTile(icon, tone: tone) }
            if typeSize.isAccessibilitySize { stacked } else {
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: Look.gap) {
                        words.frame(minWidth: leastWords, idealWidth: leastWords, maxWidth: .infinity, alignment: .leading)
                        trailing().vayadFont(.subheadline, .semibold).fixedSize()
                    }
                    stacked
                }
            }
            if opens { VayadIcon(.forward, size: 18).foregroundStyle(Look.muted) }
        }
        .frame(minHeight: Look.control)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
    }

    private var words: some View {
        VStack(alignment: .leading, spacing: 1) {
            title.vayadFont(.body, .medium).foregroundStyle(Look.ink).lineLimit(typeSize.isAccessibilitySize ? nil : 3)
            detail?.vayadFont(.footnote).foregroundStyle(Look.muted)
        }
    }

    private var stacked: some View {
        VStack(alignment: .leading, spacing: 4) {
            words
            trailing().vayadFont(.subheadline, .semibold).lineLimit(1).minimumScaleFactor(0.5)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// One line of a list with a switch at the end. The words of a VayadRow name a narrow width as their best one, and a
/// Toggle measures its height at that width. That left an empty strip under every line.
///
///     SwitchRow(Text("Overdue"), detail: Text("Payments that are past their due date."), icon: .clock, isOn: $overdue)
struct SwitchRow: View {
    private let title: Text
    private let detail: Text?
    private let icon: VayadIcon.Name?
    @Binding private var isOn: Bool

    init(_ title: Text, detail: Text? = nil, icon: VayadIcon.Name? = nil, isOn: Binding<Bool>) {
        self.title = title
        self.detail = detail
        self.icon = icon
        _isOn = isOn
    }

    var body: some View {
        Toggle(isOn: $isOn) {
            HStack(spacing: Look.gap) {
                if let icon { IconTile(icon) }
                VStack(alignment: .leading, spacing: 1) {
                    title.vayadFont(.body, .medium).foregroundStyle(Look.ink)
                    detail?.vayadFont(.footnote).foregroundStyle(Look.muted)
                }
            }
        }
        .tint(.green).frame(minHeight: Look.control)
    }
}

/// A short word about how something is doing, such as "Paid" or "3 days late".
struct StatusChip: View {
    private let words: Text
    private let tone: Tone

    init(_ words: LocalizedStringKey, tone: Tone = .neutral) {
        self.words = Text(words)
        self.tone = tone
    }

    init(verbatim words: String, tone: Tone = .neutral) {
        self.words = Text(verbatim: words)
        self.tone = tone
    }

    var body: some View {
        words.vayadFont(.caption, .medium)
            .foregroundStyle(tone.ink)
            .padding(.horizontal, 9).padding(.vertical, 3)
            .background(tone.fill, in: Capsule())
            .fixedSize(horizontal: false, vertical: true)
    }
}

/// Lets the amount move below the name when the width or the text size asks for it.
struct BalanceRow<Identity: View, Balance: View>: View {
    @ViewBuilder let identity: () -> Identity
    @ViewBuilder let balance: () -> Balance

    var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                identity()
                Spacer(minLength: 0)
                VStack(alignment: .trailing, spacing: 4) { balance() }
            }
            VStack(alignment: .leading, spacing: 6) {
                identity()
                // A number is never cut or broken over two lines.
                balance().lineLimit(1).minimumScaleFactor(0.5)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

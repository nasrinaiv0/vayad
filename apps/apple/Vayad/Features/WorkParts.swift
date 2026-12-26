import SwiftUI

/// The first letter of a name on a quiet colour of its own. The name always stands beside it.
struct ClientAvatar: View {
    let name: String
    var side: CGFloat = 40
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Text(verbatim: name.trimmingCharacters(in: .whitespaces).first?.uppercased() ?? "?")
            .font(.custom(LookWeight.semibold.file, fixedSize: side * 0.38))
            .foregroundStyle(scheme == .dark ? shade(0.40, 0.86) : shade(0.32, 0.26))
            .frame(width: side, height: side)
            .background(scheme == .dark ? shade(0.18, 0.22) : shade(0.22, 0.90),
                        in: RoundedRectangle(cornerRadius: side > 50 ? Look.cardRadius : side / 2, style: .continuous))
            .accessibilityHidden(true)
    }

    /// The same hue for a name as in the web app.
    private var hue: Int { name.unicodeScalars.reduce(0) { ($0 * 31 + Int($1.value)) % 360 } }

    private func shade(_ saturation: Double, _ lightness: Double) -> Color {
        let room: Double = min(lightness, 1 - lightness)
        let brightness: Double = lightness + saturation * room
        let strength: Double = 2 - 2 * lightness / brightness
        return Color(hue: Double(hue) / 360, saturation: strength, brightness: brightness)
    }
}

/// The inside of a sheet with a form: it scrolls when the keyboard or large text needs the room.
struct SheetForm<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) { content() }
                .padding(.horizontal, 20).padding(.top, 8).padding(.bottom, 24)
                .frame(maxWidth: 560).frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .background(Look.surface)
        #if os(iOS)
        .navigationBarTitleDisplayMode(.inline)
        #endif
    }
}

/// Something that just happened, in one sentence.
struct WorkNotice: Identifiable {
    let id = UUID()
    let words: String
    let isProblem: Bool
    let undo: (() -> Void)?

    init(_ words: LocalizedStringResource, isProblem: Bool = false, undo: (() -> Void)? = nil) {
        self.init(verbatim: String(localized: words), isProblem: isProblem, undo: undo)
    }

    init(verbatim words: String, isProblem: Bool = false, undo: (() -> Void)? = nil) {
        self.words = words
        self.isProblem = isProblem
        self.undo = undo
    }
}

extension View {
    /// Shows a notice at the top of the page. A confirmation leaves by itself. A problem stays until it is closed.
    func workNotice(_ notice: Binding<WorkNotice?>) -> some View { modifier(NoticeAtTop(notice: notice)) }
}

private struct NoticeAtTop: ViewModifier {
    @Binding var notice: WorkNotice?
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityVoiceOverEnabled) private var voiceOver

    func body(content: Content) -> some View {
        content
            .overlay(alignment: .top) {
                if let notice {
                    NoticeBar(notice: notice) { self.notice = nil }
                        .transition(reduceMotion ? .opacity : .move(edge: .top).combined(with: .opacity))
                }
            }
            .animation(reduceMotion ? nil : .spring(duration: 0.35, bounce: 0.15), value: notice?.id)
            .task(id: notice?.id) {
                guard let shown = notice, !shown.isProblem else { return }
                // Undo needs longer, and much longer for someone who hears the page.
                try? await Task.sleep(for: .seconds(shown.undo == nil ? 4 : voiceOver ? 20 : 8))
                if !Task.isCancelled, notice?.id == shown.id { notice = nil }
            }
    }
}

private struct NoticeBar: View {
    let notice: WorkNotice
    let close: () -> Void
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        HStack(spacing: 10) {
            VayadIcon(notice.isProblem ? .alertTriangle : .checkCircle, size: 18).foregroundStyle(notice.isProblem ? Look.late : Look.paid)
            Text(verbatim: notice.words).vayadFont(.subheadline, .medium)
                .lineLimit(notice.isProblem || typeSize.isAccessibilitySize ? 6 : 3).frame(maxWidth: .infinity, alignment: .leading)
            if let undo = notice.undo {
                Button("Undo") {
                    undo()
                    close()
                }
                .buttonStyle(CardLink())
            } else if notice.isProblem { IconButton("Dismiss", icon: .close, action: close) }
        }
        .padding(.horizontal, 16).padding(.vertical, 4).frame(minHeight: 48)
        .vayadGlass(in: RoundedRectangle(cornerRadius: 24, style: .continuous))
        .frame(maxWidth: 480).padding(.horizontal, 16).padding(.top, 6)
        .dynamicTypeSize(...DynamicTypeSize.accessibility2)
        .onAppear { AccessibilityNotification.Announcement(notice.words).post() }
    }
}

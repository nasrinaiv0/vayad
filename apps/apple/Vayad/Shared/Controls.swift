import SwiftUI

/// A capsule at least 44 points high, also when its words wrap. One main button per screen or card.
///
///     Button("Send") { … }.buttonStyle(.vayadPrimary)
///     Button { … } label: { Label("Print", icon: .print).frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
struct VayadActionStyle: ButtonStyle {
    enum Kind { case primary, quiet, danger }

    private let kind: Kind
    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    init(_ kind: Kind) { self.kind = kind }
    init(primary: Bool = false) { kind = primary ? .primary : .quiet }

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .vayadFont(.callout, .semibold)
            .foregroundStyle(ink)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 18).padding(.vertical, 10)
            .frame(minHeight: Look.control)
            .background(fill(pressed: configuration.isPressed), in: RoundedRectangle(cornerRadius: Look.control / 2, style: .continuous))
            .contentShape(Rectangle())
            .opacity(isEnabled ? 1 : 0.5)
            .scaleEffect(configuration.isPressed && !reduceMotion ? 0.98 : 1)
            .animation(reduceMotion ? nil : .easeOut(duration: 0.14), value: configuration.isPressed)
    }

    private var ink: Color {
        switch kind {
        case .primary: Look.onAccent
        case .quiet: Look.ink
        case .danger: Look.late
        }
    }

    private func fill(pressed: Bool) -> Color {
        switch kind {
        case .primary: pressed ? Look.accentPressed : Look.accent
        case .quiet: pressed ? Look.pressed : Look.raised
        case .danger: Look.lateFill.opacity(pressed ? 0.7 : 1)
        }
    }
}

extension ButtonStyle where Self == VayadActionStyle {
    static var vayadPrimary: VayadActionStyle { VayadActionStyle(.primary) }
    static var vayadQuiet: VayadActionStyle { VayadActionStyle(.quiet) }
    static var vayadDanger: VayadActionStyle { VayadActionStyle(.danger) }
}

/// A button that is only an icon. The name is read out, and shown when the pointer rests on it.
struct IconButton: View {
    private let name: LocalizedStringKey
    private let icon: VayadIcon.Name
    private let action: () -> Void

    init(_ name: LocalizedStringKey, icon: VayadIcon.Name, action: @escaping () -> Void) {
        self.name = name
        self.icon = icon
        self.action = action
    }

    var body: some View {
        Button(action: action) {
            VayadIcon(icon, size: 22).frame(minWidth: Look.control, minHeight: Look.control).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(name)
        .help(name)
    }
}

#if DEBUG
#Preview("Buttons") {
    NavigationStack {
        ScrollView {
            VStack(spacing: 12) {
                Button { } label: { Label("Send", icon: .paperPlane).frame(maxWidth: .infinity) }.buttonStyle(.vayadPrimary)
                Button { } label: { Label("Print", icon: .print).frame(maxWidth: .infinity) }.buttonStyle(.vayadQuiet)
                Button { } label: { Label("Delete", icon: .trash).frame(maxWidth: .infinity) }.buttonStyle(.vayadDanger)
                Button("Not available yet") {}.buttonStyle(.vayadPrimary).disabled(true)
                HStack { IconButton("Search", icon: .search) {}; IconButton("Notifications", icon: .notifications) {}; IconButton("Settings", icon: .settings) {} }
                    .padding(.horizontal, 6).vayadGlass(interactive: true)
            }
            .card().padding()
        }
        .background(Look.canvas)
        .innerPage("Buttons", backTo: "Home")
    }
    .vayadLook()
}
#endif

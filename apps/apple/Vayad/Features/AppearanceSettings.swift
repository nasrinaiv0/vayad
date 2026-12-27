import SwiftUI

/// Light or dark, and how much moves.
struct AppearanceSettings: View {
    @AppStorage("vayad.theme") private var theme = "system"
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        SettingsForm {
            SettingsGroup("Theme", note: "System follows your device setting.") { ThemeChoice(theme: $theme) }
            SettingsGroup("Motion", note: reduceMotion ? "Your device already reduces motion." : "Your device’s reduced motion setting also applies.") {
                Toggle(isOn: $lessMotion) { Text("Reduce motion").vayadFont(.body, .medium) }.tint(.green)
            }
            SettingsGroup("Introduction film") {
                IntroReplay().buttonStyle(.vayadQuiet)
            }
            SettingsGroup(note: "Text size, bold text, contrast and transparency follow your device’s settings.") {
                Button("Reset appearance") { (theme, lessMotion) = ("system", false) }
                    .buttonStyle(.vayadQuiet).disabled(theme == "system" && !lessMotion)
            }
        }
        .innerPage("Appearance", backTo: String(localized: "Settings"))
    }
}

/// Three small pictures of the app, one of them chosen.
private struct ThemeChoice: View {
    @Binding var theme: String
    @Environment(\.dynamicTypeSize) private var textSize

    private struct Choice: Identifiable {
        let id: String
        let name: LocalizedStringKey
        let icon: VayadIcon.Name
    }
    private let choices = [Choice(id: "system", name: "System", icon: .monitor), Choice(id: "light", name: "Light", icon: .sun), Choice(id: "dark", name: "Dark", icon: .moon)]

    var body: some View {
        let layout = textSize.isAccessibilitySize ? AnyLayout(VStackLayout(spacing: Look.gap)) : AnyLayout(HStackLayout(spacing: Look.gap))
        layout {
            ForEach(choices) { choice in
                Button { theme = choice.id } label: { tile(choice) }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(theme == choice.id ? .isSelected : [])
            }
        }
        .padding(.vertical, 6)
        .sensoryFeedback(.selection, trigger: theme)
    }

    private func tile(_ choice: Choice) -> some View {
        let isChosen = theme == choice.id
        return VStack(spacing: 8) {
            VayadIcon(choice.icon, size: 22)
                .foregroundStyle(choice.id == "dark" ? Color.white : Color.black)
                .padding(8).background(choice.id == "dark" ? Color.black : Color.white, in: Circle())
                .frame(maxWidth: .infinity, minHeight: 60)
                .background { ThemeSwatch(theme: choice.id) }
                .overlay(alignment: .topTrailing) {
                    if isChosen { VayadIcon(.check, size: 14).foregroundStyle(Look.canvas).padding(3).background(Look.ink, in: Circle()).padding(5) }
                }
            Text(choice.name).vayadFont(.subheadline, isChosen ? .semibold : .medium).lineLimit(1).minimumScaleFactor(0.8)
        }
        .padding(8)
        .background(isChosen ? Look.accent.opacity(0.22) : Color.clear, in: RoundedRectangle(cornerRadius: 18, style: .continuous))
        .contentShape(Rectangle())
    }
}

/// The colours of a theme. "System" shows both, cut across the middle.
private struct ThemeSwatch: View {
    let theme: String
    private let light = Color(red: 0.95, green: 0.95, blue: 0.95)
    private let dark = Color(red: 0.11, green: 0.11, blue: 0.11)

    var body: some View {
        ZStack {
            theme == "dark" ? dark : light
            if theme == "system" { HalfCut().fill(dark) }
        }
        .clipShape(RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous))
    }

    private struct HalfCut: Shape {
        func path(in rect: CGRect) -> Path {
            Path { path in
                path.move(to: CGPoint(x: rect.minX, y: rect.minY))
                path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
                path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
                path.closeSubpath()
            }
        }
    }
}

#if DEBUG
#Preview("Appearance") { NavigationStack { AppearanceSettings() }.vayadLook() }
#endif

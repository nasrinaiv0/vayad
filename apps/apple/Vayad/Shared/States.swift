import SwiftUI

/// Nothing to show yet: the fox, one sentence and at most one thing to do.
///
///     EmptyState("No clients yet", text: "Clients appear here when you save an invoice.", button: "New invoice") { … }
struct EmptyState: View {
    private let title: LocalizedStringKey
    private let text: LocalizedStringKey?
    private let button: LocalizedStringKey?
    private let action: () -> Void
    @ScaledMetric private var fox: CGFloat = 104

    init(_ title: LocalizedStringKey, text: LocalizedStringKey? = nil, button: LocalizedStringKey? = nil, action: @escaping () -> Void = {}) {
        self.title = title
        self.text = text
        self.button = button
        self.action = action
    }

    var body: some View {
        VStack(spacing: 8) {
            Image(decorative: "VayadFox").resizable().scaledToFit().frame(width: min(fox, 160), height: min(fox, 160))
            Text(title).vayadFont(.title3).accessibilityAddTraits(.isHeader)
            if let text { Text(text).vayadFont(.subheadline).foregroundStyle(Look.muted) }
            if let button { Button(button, action: action).buttonStyle(.vayadPrimary).padding(.top, 6) }
        }
        .frame(maxWidth: 420)
        .multilineTextAlignment(.center)
        .padding(.horizontal, 16).padding(.vertical, 28)
        .frame(maxWidth: .infinity)
    }
}

/// What happened, and a way to try again. `message` comes from `error.localizedDescription`.
struct ErrorState: View {
    let message: String
    var retry: (() async -> Void)?
    @State private var trying = false

    var body: some View {
        VStack(spacing: 8) {
            IconTile(.alertCircle, tone: .late)
            Text("Something went wrong").vayadFont(.title3).accessibilityAddTraits(.isHeader)
            Text(message).vayadFont(.subheadline).foregroundStyle(Look.muted)
            if let retry {
                Button(trying ? "Trying…" : "Try again") {
                    trying = true
                    Task {
                        await retry()
                        trying = false
                    }
                }
                .buttonStyle(.vayadQuiet).disabled(trying).padding(.top, 6)
            }
        }
        .frame(maxWidth: 420)
        .multilineTextAlignment(.center)
        .padding(.horizontal, 16).padding(.vertical, 28)
        .frame(maxWidth: .infinity)
        .onAppear { AccessibilityNotification.Announcement(message).post() }
    }
}

/// Rows of the size that is about to appear. VoiceOver hears `label` instead.
struct LoadingRows: View {
    let label: LocalizedStringKey
    var count = 4
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @AppStorage("vayad.reduceMotion") private var lessMotion = false
    @ScaledMetric private var side: CGFloat = 40
    @State private var dim = false

    var body: some View {
        VStack(spacing: 14) {
            ForEach(0..<count, id: \.self) { index in
                HStack(spacing: Look.gap) {
                    RoundedRectangle(cornerRadius: Look.innerRadius, style: .continuous).frame(width: min(side, 56), height: min(side, 56))
                    VStack(alignment: .leading, spacing: 8) {
                        Capsule().frame(maxWidth: index.isMultiple(of: 2) ? 190 : 150).frame(height: 12)
                        Capsule().frame(maxWidth: index.isMultiple(of: 2) ? 110 : 130).frame(height: 10)
                    }
                    Spacer(minLength: 0)
                    Capsule().frame(width: 64, height: 12)
                }
            }
        }
        .foregroundStyle(Look.raised)
        .opacity(dim ? 0.55 : 1)
        .card()
        .onAppear {
            guard !reduceMotion, !lessMotion else { return }
            withAnimation(.easeInOut(duration: 0.8).repeatForever()) { dim = true }
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(label)
        .accessibilityAddTraits(.updatesFrequently)
    }
}

/// Every state of something that comes from the service. A screen writes only what it looks like when it is there.
struct StateView<Value, Content: View>: View {
    let state: LoadState<Value>
    let loadingLabel: LocalizedStringKey
    var empty = EmptyState("Nothing here yet")
    var retry: () async -> Void = {}
    @ViewBuilder let content: (Value) -> Content

    var body: some View {
        switch state {
        case .loading: LoadingRows(label: loadingLabel)
        case .empty: empty
        case .failed(let message): ErrorState(message: message, retry: retry)
        case .ready(let value): content(value)
        }
    }
}

#if DEBUG
#Preview("States") {
    ScrollView {
        VStack(spacing: 16) {
            EmptyState("No clients yet", text: "Clients appear here when you save an invoice.", button: "New invoice").card()
            ErrorState(message: "You're offline. Check your connection and try again.", retry: {}).card()
            LoadingRows(label: "Loading clients…")
        }
        .padding()
    }
    .background(Look.canvas)
    .vayadLook()
}
#endif

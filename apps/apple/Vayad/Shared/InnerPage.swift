import SwiftUI

/// The way back on every page inside another page: always the word "Back" beside its arrow.
/// `to` tells VoiceOver where it goes, such as "Clients".
struct BackButton: View {
    var to: String?
    /// The navigation bar gives its buttons their height.
    var inBar = false
    let action: () -> Void
    @Environment(\.usesVerticalBar) private var vertical

    var body: some View {
        button
            .accessibilityLabel(to.map { Text("Back to \($0)") } ?? Text("Back"))
            .keyboardShortcut("[", modifiers: .command)
    }

    @ViewBuilder private var button: some View {
        if vertical && inBar {
            Button("Back", systemImage: "chevron.backward", action: action)
        } else {
            Button(action: action) {
                HStack(spacing: 2) {
                    VayadIcon(.back, size: 22)
                    Text("Back").vayadFont(.body, .medium)
                }
                .frame(minHeight: inBar ? nil : Look.control)
                .contentShape(Rectangle())
            }
        }
    }
}

/// Keep Back readable without the shared glass surround. The toolbar still
/// supplies its tap area, keyboard shortcut and vertical layout on iPhone Duo.
struct BackToolbarItem: ToolbarContent {
    var to: String?
    var placement: ToolbarItemPlacement = .cancellationAction
    var disabled = false
    let action: () -> Void

    var body: some ToolbarContent {
        if #available(iOS 26.0, macOS 26.0, *) {
            ToolbarItem(placement: placement) { button }.sharedBackgroundVisibility(.hidden)
        } else {
            ToolbarItem(placement: placement) { button }
        }
    }

    private var button: some View {
        BackButton(to: to, inBar: true, action: action).disabled(disabled)
    }
}

extension View {
    /// A page inside another page: its title, a visible Back, and room for one action through `.toolbar`.
    /// The swipe from the edge still goes back. `action` replaces going back, for a page that must ask first.
    func innerPage(_ title: LocalizedStringKey, backTo place: String? = nil, action: (() -> Void)? = nil) -> some View {
        navigationTitle(title).modifier(InnerPage(place: place, action: action))
    }

    /// A page inside another page whose title is the person's own words, such as a client's name.
    func innerPage(verbatim title: String, backTo place: String? = nil, action: (() -> Void)? = nil) -> some View {
        navigationTitle(Text(verbatim: title)).modifier(InnerPage(place: place, action: action))
    }

    /// The system places Close alongside other cancellation actions.
    func sheetClose(_ close: @escaping () -> Void) -> some View {
        toolbar {
            #if os(iOS)
            ToolbarItem(placement: .cancellationAction) { Button("Close", systemImage: "xmark", action: close).keyboardShortcut(.cancelAction) }
            #else
            ToolbarItem(placement: .cancellationAction) { Button("Close", action: close) }
            #endif
        }
    }
}

struct CloseButton: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) { VayadIcon(.close, size: 20).frame(minWidth: 30, minHeight: 30) }
            .accessibilityLabel("Close")
            .keyboardShortcut(.cancelAction)
    }
}

private struct InnerPage: ViewModifier {
    let place: String?
    let action: (() -> Void)?
    @Environment(\.dismiss) private var dismiss

    func body(content: Content) -> some View {
        #if os(iOS)
        content
            .navigationBarTitleDisplayMode(.inline)
            .navigationBarBackButtonHidden()
            .toolbar {
                BackToolbarItem(to: place) { if let action { action() } else { dismiss() } }
            }
            // A page that must ask first keeps the swipe off, so nothing is lost by accident.
            .background { SwipeBack(allowed: action == nil).frame(width: 0, height: 0).accessibilityHidden(true) }
        #else
        content
        #endif
    }
}

#if os(iOS)
/// Apple stops the swipe back when a page draws its own Back button. This turns it on again for this page only.
private struct SwipeBack: UIViewControllerRepresentable {
    let allowed: Bool

    func makeUIViewController(context: Context) -> Controller { Controller() }
    func updateUIViewController(_ controller: Controller, context: Context) { controller.allowed = allowed }

    final class Controller: UIViewController, UIGestureRecognizerDelegate {
        var allowed = true
        private weak var original: (any UIGestureRecognizerDelegate)?

        override func viewDidAppear(_ animated: Bool) {
            super.viewDidAppear(animated)
            guard let swipe = navigationController?.interactivePopGestureRecognizer, swipe.delegate !== self else { return }
            original = swipe.delegate
            swipe.delegate = self
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            guard let swipe = navigationController?.interactivePopGestureRecognizer, swipe.delegate === self else { return }
            swipe.delegate = original
        }

        func gestureRecognizerShouldBegin(_ gesture: UIGestureRecognizer) -> Bool {
            allowed && (navigationController?.viewControllers.count ?? 0) > 1
        }
    }
}
#endif

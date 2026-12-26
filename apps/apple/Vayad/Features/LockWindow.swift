#if os(iOS)
import SwiftUI

/// The lock page in a window of its own. It stands above every sheet and question, also Apple's own, so what the person
/// was doing stays below it: the open form, or "Did you send it?".
@MainActor final class LockWindow {
    fileprivate weak var place: UIView?
    private(set) var front: UIWindow?
    private var below: [UIWindow] = []
    private weak var lastKey: UIWindow?

    /// Shows the page of this lock, or takes it away.
    func show(_ lock: DeviceAppLock?) {
        guard let lock else { return remove() }
        guard front == nil, let scene = place?.window?.windowScene else { return }
        lastKey = scene.keyWindow
        below = scene.windows
        // No keyboard stands above the lock, and VoiceOver finds nothing under it.
        for window in below {
            window.endEditing(true)
            window.accessibilityElementsHidden = true
        }
        let page = UIWindow(windowScene: scene)
        page.windowLevel = .alert + 1
        page.rootViewController = UIHostingController(rootView: LockPage().vayadLook().modifier(ChosenTheme()).environment(lock))
        page.makeKeyAndVisible()
        front = page
    }

    private func remove() {
        guard let page = front else { return }
        front = nil
        below.forEach { $0.accessibilityElementsHidden = false }
        below = []
        page.isHidden = true
        lastKey?.makeKey()
    }
}

/// Tells the lock which screen of the iPad it belongs to.
struct LockWindowPlace: UIViewRepresentable {
    let window: LockWindow

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.isUserInteractionEnabled = false
        window.place = view
        return view
    }
    func updateUIView(_ view: UIView, context: Context) {}
}
#endif

#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Shows a real screen with made-up content and keeps a picture of it. Names must be listed in `reader_screens.py`.
@MainActor extension XCTestCase {
    func save(_ window: UIWindow, _ name: String) {
        let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
            window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
        }
        guard let png = image.pngData() else { return XCTFail("No picture of \(name)") }
        let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
        attachment.name = "vayad-\(name)"
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Every page gets the app lock, as it does from `VayadApp`. A page without it would stop the app.
    func show(_ view: some View) throws -> UIWindow {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view.vayadLook().environment(DeviceAppLock()))
        window.overrideUserInterfaceStyle = .light
        window.makeKeyAndVisible()
        return window
    }

    /// The page that is open has this title in its bar.
    func shows(_ title: String, in window: UIWindow) -> Bool {
        func bars(_ view: UIView) -> [UINavigationBar] { (view as? UINavigationBar).map { [$0] } ?? view.subviews.flatMap(bars) }
        return bars(window).contains { $0.topItem?.title == title }
    }

    /// A hidden window still listens. Its app would take a request that is meant for the next one.
    func close(_ window: UIWindow) {
        window.rootViewController?.dismiss(animated: false)
        window.rootViewController = nil
        window.isHidden = true
    }
}
#endif

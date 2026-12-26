#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// The smallest iPhone, also with its largest display setting, and the same phone on its side.
enum SmallScreen {
    case narrow, landscape
    var size: CGSize { self == .narrow ? CGSize(width: 320, height: 568) : CGSize(width: 667, height: 375) }
}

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

    /// Every page gets the app lock, as it does from `VayadApp`. A page without it would stop the app. `screen` is a
    /// smaller screen than the one the test runs on.
    func show(_ view: some View, on screen: SmallScreen? = nil) throws -> UIWindow {
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.rootViewController = UIHostingController(rootView: view.vayadLook().environment(DeviceAppLock()))
        window.overrideUserInterfaceStyle = .light
        if let screen {
            window.frame = CGRect(origin: .zero, size: screen.size)
            window.traitOverrides.horizontalSizeClass = .compact
            window.traitOverrides.verticalSizeClass = screen == .landscape ? .compact : .regular
        }
        window.makeKeyAndVisible()
        return window
    }

    /// The page that is open has this title in its bar.
    func shows(_ title: String, in window: UIWindow) -> Bool {
        func bars(_ view: UIView) -> [UINavigationBar] { (view as? UINavigationBar).map { [$0] } ?? view.subviews.flatMap(bars) }
        return bars(window).contains { $0.topItem?.title == title }
    }

    /// The five places stand at the bottom, on an iPad too.
    func placesAreBelow(_ window: UIWindow) -> Bool {
        func bars(_ view: UIView) -> [UITabBar] { (view as? UITabBar).map { [$0] } ?? view.subviews.flatMap(bars) }
        return bars(window).contains { !$0.isHidden && $0.items?.count == 5 && $0.convert($0.bounds, to: window).minY > window.bounds.midY }
    }

    /// A hidden window still listens. Its app would take a request that is meant for the next one.
    func close(_ window: UIWindow) {
        window.rootViewController?.dismiss(animated: false)
        window.rootViewController = nil
        window.isHidden = true
    }
}
#endif

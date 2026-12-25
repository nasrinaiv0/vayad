#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Draws every scene of the introduction as someone with reduced motion sees it. It needs no account, sign-in or request.
@MainActor final class IntroScreensTests: XCTestCase {
    func testEverySceneHasItsPictureAndWords() async throws {
        let settings = UserDefaults.standard, key = "vayad.reduceMotion", before = settings.object(forKey: key)
        settings.set(true, forKey: key)
        defer { if let before { settings.set(before, forKey: key) } else { settings.removeObject(forKey: key) } }
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true }
        var pictures = Set<Data>()
        for moment in IntroScene.allCases {
            window.rootViewController = UIHostingController(rootView: IntroFilm(from: moment) {}.fontDesign(.rounded))
            window.makeKeyAndVisible()
            var image = draw(window)
            for _ in 0..<40 where !hasPicture(image) {
                try await Task.sleep(for: .milliseconds(250))
                image = draw(window)
            }
            XCTAssertTrue(hasPicture(image), "\(moment) shows no picture")
            // The picture fades in.
            try await Task.sleep(for: .milliseconds(400))
            let png = try XCTUnwrap(draw(window).pngData())
            XCTAssertTrue(pictures.insert(png).inserted, "\(moment) looks like another scene")
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = "vayad-intro-\(moment)"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }

    private func draw(_ window: UIWindow) -> UIImage {
        UIGraphicsImageRenderer(bounds: window.bounds).image { _ in window.drawHierarchy(in: window.bounds, afterScreenUpdates: true) }
    }

    /// The words and buttons are on the lower half of a phone, and at the left on a wide screen. The upper right part is
    /// black until the picture is there.
    private func hasPicture(_ image: UIImage) -> Bool {
        guard let whole = image.cgImage else { return false }
        let wide = CGFloat(whole.width), high = CGFloat(whole.height), side = 24
        guard let part = whole.cropping(to: CGRect(x: wide * 0.55, y: high * 0.16, width: wide * 0.4, height: high * 0.34)),
              let canvas = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side, space: CGColorSpaceCreateDeviceGray(),
                                     bitmapInfo: CGImageAlphaInfo.none.rawValue) else { return false }
        canvas.draw(part, in: CGRect(x: 0, y: 0, width: side, height: side))
        guard let bytes = canvas.data?.bindMemory(to: UInt8.self, capacity: side * side) else { return false }
        return UnsafeBufferPointer(start: bytes, count: side * side).filter { $0 > 90 }.count > 12
    }
}
#endif

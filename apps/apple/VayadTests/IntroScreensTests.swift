#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Draws one moment of every scene of the introduction. It needs no account, sign-in or request.
@MainActor final class IntroScreensTests: XCTestCase {
    func testIntroductionScenes() async throws {
        let moments: [(IntroScene, TimeInterval)] = [(.open, 3.5), (.write, 2.8), (.style, 3.5), (.plan, 4), (.plan, 8.8), (.share, 2.45)]
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        defer { window.isHidden = true }
        var pictures = Set<Data>()
        for (moment, time) in moments {
            window.rootViewController = UIHostingController(rootView: IntroStage(scene: moment, from: moment, time: time)
                .padding(20).background(Color.black.ignoresSafeArea()).environment(\.colorScheme, .dark).fontDesign(.rounded))
            window.makeKeyAndVisible()
            try await Task.sleep(for: .milliseconds(600))
            let image = UIGraphicsImageRenderer(bounds: window.bounds).image { _ in
                window.drawHierarchy(in: window.bounds, afterScreenUpdates: true)
            }
            let png = try XCTUnwrap(image.pngData())
            XCTAssertTrue(pictures.insert(png).inserted, "\(moment) at \(time) looks like another scene")
            let attachment = XCTAttachment(data: png, uniformTypeIdentifier: "public.png")
            attachment.name = "vayad-intro-\(moment)-\(Int(time * 10))"
            attachment.lifetime = .keepAlways
            add(attachment)
        }
    }
}
#endif

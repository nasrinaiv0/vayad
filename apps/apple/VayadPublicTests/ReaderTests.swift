import XCTest

/// No account, network request, sign-in form, or simulated identity is needed.
final class ReaderTests: XCTestCase {
    @MainActor private func save(_ name: String) {
        let image = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        image.name = "vayad-\(name)"
        image.lifetime = .keepAlways
        add(image)
    }

    @MainActor func testPublicDocumentsAndReturnToApp() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-vayad.film.seen", "YES", "-vayad.reduceMotion", "YES", "-AppleLanguages", "(en)"]
        app.launch()
        let policy = app.buttons["Privacy Policy"]
        XCTAssertTrue(policy.waitForExistence(timeout: 15))
        XCTAssertTrue(app.buttons["Browse templates"].exists)
        XCTAssertTrue(app.buttons["Sign in"].exists)
        policy.tap()
        let firstHeading = app.staticTexts["1. In short"]
        XCTAssertTrue(firstHeading.waitForExistence(timeout: 10))
        save("privacy")
        app.segmentedControls.buttons["Terms"].tap()
        XCTAssertTrue(app.staticTexts["1. Who provides Vayad"].waitForExistence(timeout: 10))
        app.segmentedControls.buttons["Privacy"].tap()
        XCTAssertTrue(firstHeading.waitForExistence(timeout: 10))
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(firstHeading.waitForExistence(timeout: 10))
        app.buttons["Done"].firstMatch.tap()
        let help = app.buttons["Help Center"]
        XCTAssertTrue(help.waitForExistence(timeout: 10))
        help.tap()
        // The question is a button that opens its answer.
        XCTAssertTrue(app.descendants(matching: .any)["Where do I start?"].firstMatch.waitForExistence(timeout: 10))
        save("help")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(policy.waitForExistence(timeout: 10))
    }

    @MainActor func testTheIntroductionPlaysFirstAndLeadsToTheWelcomePage() {
        continueAfterFailure = false
        let app = XCUIApplication()
        app.launchArguments = ["-vayad.film.seen", "NO", "-vayad.reduceMotion", "YES", "-AppleLanguages", "(en)"]
        app.launch()
        XCTAssertTrue(app.buttons["Skip"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["Sign in"].exists)
        // Without motion a scene waits for the person.
        for _ in 0..<4 { app.buttons["Next"].tap() }
        XCTAssertTrue(app.buttons["Get started"].waitForExistence(timeout: 10))
        app.buttons["Get started"].tap()
        XCTAssertTrue(app.buttons["Sign in"].waitForExistence(timeout: 10))
        XCTAssertFalse(app.buttons["Skip"].exists)
    }

    @MainActor func testAppLockHidesWelcomeAndEditorOnColdLaunch() {
        let app = XCUIApplication()
        app.launchArguments = ["-vayad.deviceAppLock", "YES", "-AppleLanguages", "(en)"]
        app.launch()
        XCTAssertTrue(app.buttons["Unlock Vayad"].waitForExistence(timeout: 15))
        XCTAssertFalse(app.buttons["Browse templates"].exists)
        XCTAssertFalse(app.buttons["Sign in"].exists)
        XCTAssertFalse(app.textFields.firstMatch.exists)
    }
}

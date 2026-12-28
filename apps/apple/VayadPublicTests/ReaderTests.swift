import XCTest

/// No account, network request, sign-in form, or simulated identity is needed.
final class ReaderTests: XCTestCase {
    /// A busy Mac needs longer. A wait ends as soon as the screen is there.
    private let patience: TimeInterval = 40
    private var isStarting = false
    private var neverStarted = false
    /// What Xcode says when the simulator, not the app, failed to start it. The second is from the iPad run of 27 December 2026, where the same build started ten seconds later.
    private static let gaveUp = ["does not have a process ID", "Timed out while launching application"]

    /// A crowded simulator can give up before it starts the app at all. One more try tells that apart from an app that can't start.
    override func record(_ issue: XCTIssue) {
        if isStarting, Self.gaveUp.contains(where: { issue.compactDescription.contains($0) }) { neverStarted = true } else { super.record(issue) }
    }

    @MainActor private func start(_ arguments: String...) -> XCUIApplication {
        let app = XCUIApplication()
        app.launchArguments = arguments + ["-AppleLanguages", "(en)"]
        isStarting = true
        app.launch()
        isStarting = false
        if neverStarted {
            neverStarted = false
            app.launch()
        }
        return app
    }

    @MainActor private func save(_ name: String) {
        let image = XCTAttachment(data: XCUIScreen.main.screenshot().pngRepresentation, uniformTypeIdentifier: "public.png")
        image.name = "vayad-\(name)"
        image.lifetime = .keepAlways
        add(image)
    }

    @MainActor func testPublicDocumentsAndReturnToApp() {
        continueAfterFailure = false
        let app = start("-vayad.film.seen", "YES", "-vayad.reduceMotion", "YES")
        let policy = app.buttons["Privacy Policy"]
        XCTAssertTrue(policy.waitForExistence(timeout: patience))
        XCTAssertTrue(app.buttons["Browse templates"].exists)
        XCTAssertTrue(app.buttons["Sign in"].exists)
        policy.tap()
        let firstHeading = app.staticTexts["1. In short"]
        XCTAssertTrue(firstHeading.waitForExistence(timeout: patience))
        save("privacy")
        app.segmentedControls.buttons["Terms"].tap()
        XCTAssertTrue(app.staticTexts["1. Who provides Vayad"].waitForExistence(timeout: patience))
        app.segmentedControls.buttons["Privacy"].tap()
        XCTAssertTrue(firstHeading.waitForExistence(timeout: patience))
        XCUIDevice.shared.press(.home)
        app.activate()
        XCTAssertTrue(firstHeading.waitForExistence(timeout: patience))
        app.buttons["Done"].firstMatch.tap()
        let help = app.buttons["Help Center"]
        XCTAssertTrue(help.waitForExistence(timeout: patience))
        help.tap()
        // The question is a button that opens its answer.
        XCTAssertTrue(app.descendants(matching: .any)["Where do I start?"].firstMatch.waitForExistence(timeout: patience))
        save("help")
        app.buttons["Done"].firstMatch.tap()
        XCTAssertTrue(policy.waitForExistence(timeout: patience))
    }

    @MainActor func testTheIntroductionPlaysFirstAndLeadsToTheWelcomePage() {
        continueAfterFailure = false
        let app = start("-vayad.film.seen", "NO", "-vayad.reduceMotion", "YES")
        XCTAssertTrue(app.buttons["Skip"].waitForExistence(timeout: patience))
        XCTAssertFalse(app.buttons["Sign in"].exists)
        // Without motion a scene waits for the person.
        for _ in 0..<4 { app.buttons["Next"].tap() }
        XCTAssertTrue(app.buttons["Get started"].waitForExistence(timeout: patience))
        app.buttons["Get started"].tap()
        XCTAssertTrue(app.buttons["Sign in"].waitForExistence(timeout: patience))
        XCTAssertFalse(app.buttons["Skip"].exists)
    }

    @MainActor func testAppLockHidesWelcomeAndEditorOnColdLaunch() {
        let app = start("-vayad.deviceAppLock", "YES")
        XCTAssertTrue(app.buttons["Unlock Vayad"].waitForExistence(timeout: patience))
        XCTAssertTrue(app.buttons.matching(NSPredicate(format: "label == %@", "Use device passcode")).firstMatch.exists)
        XCTAssertFalse(app.secureTextFields.firstMatch.exists)
        XCTAssertFalse(app.buttons["Continue as guest"].exists)
        XCTAssertFalse(app.buttons["Browse templates"].exists)
        XCTAssertFalse(app.buttons["Sign in"].exists)
        XCTAssertFalse(app.textFields.firstMatch.exists)
    }

    @MainActor func testGuestsGetOnlyTheBlankStandardForm() {
        continueAfterFailure = false
        let app = start("-vayad.film.seen", "YES", "-vayad.reduceMotion", "YES")
        let guest = app.buttons["Continue as guest"]
        XCTAssertTrue(guest.waitForExistence(timeout: patience))
        guest.tap()
        XCTAssertTrue(app.buttons["Not now"].waitForExistence(timeout: patience))
        app.buttons["Not now"].tap()
        XCTAssertTrue(app.buttons["Review invoice"].waitForExistence(timeout: patience))
        XCTAssertFalse(app.buttons["Review invoice"].isEnabled)
        XCTAssertFalse(app.buttons["Send invoice"].exists)
        XCTAssertFalse(app.buttons["Share"].exists)
        XCTAssertFalse(app.buttons["Settings"].exists)
        app.buttons["Close"].firstMatch.tap()
        XCTAssertTrue(guest.waitForExistence(timeout: patience))
    }
}

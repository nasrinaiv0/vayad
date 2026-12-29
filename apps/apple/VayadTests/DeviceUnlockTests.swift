import LocalAuthentication
import XCTest
@testable import Vayad

@MainActor final class DeviceUnlockTests: XCTestCase {
    private func lock(_ evaluate: @escaping DeviceAppLock.Evaluation) throws -> DeviceAppLock {
        let suite = "vayad-lock-test." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        defaults.set(true, forKey: "vayad.deviceAppLock")
        return DeviceAppLock(defaults: defaults, evaluate: evaluate)
    }

    func testPasscodeIsExplicitAndTheVerifiedContextIsConsumedOnce() async throws {
        var checks = [DeviceUnlock]()
        let gate = try lock { _, method, _ in checks.append(method); return true }
        await gate.unlock(using: .passcode)
        XCTAssertFalse(gate.locked)
        XCTAssertEqual(checks, [.passcode])
        let handedOff = await gate.authorizeSavedSession(using: .owner)
        XCTAssertNotNil(handedOff)
        XCTAssertEqual(checks, [.passcode])
        handedOff?.invalidate()
        XCTAssertNil(gate.takeVerified())
        gate.protectInBackground()
        XCTAssertTrue(gate.locked)
        await gate.unlock()
        XCTAssertEqual(checks, [.passcode, .owner])
        gate.protectInBackground()
        XCTAssertNil(gate.takeVerified())
    }

    func testDeniedOrCancelledCheckDoesNotAdmitAnyone() async throws {
        let gate = try lock { _, method, _ in
            if method == .passcode { throw LAError(.userCancel) }
            return false
        }
        await gate.unlock()
        XCTAssertTrue(gate.locked)
        await gate.unlock(using: .passcode)
        XCTAssertTrue(gate.locked)
        XCTAssertNil(gate.takeVerified())
        XCTAssertFalse(gate.authenticating)
        let context = await gate.authorizeSavedSession(using: .owner)
        XCTAssertNil(context)
    }

    func testBackgroundInvalidatesOutstandingAttemptAndRepeatedTap() async throws {
        let (started, signal) = AsyncStream<Void>.makeStream()
        var finish: CheckedContinuation<Bool, Never>?
        var count = 0
        let gate = try lock { _, _, _ in
            count += 1
            guard count == 1 else { XCTFail("A second prompt started"); return false }
            return await withCheckedContinuation { finish = $0; signal.yield(()) }
        }
        let current = Task { await gate.unlock() }
        var events = started.makeAsyncIterator()
        _ = await events.next()
        signal.finish()
        await gate.unlock(using: .passcode)
        XCTAssertEqual(count, 1)
        gate.protectInBackground()
        finish?.resume(returning: true)
        await current.value
        XCTAssertTrue(gate.locked)
        XCTAssertNil(gate.takeVerified())
    }
}

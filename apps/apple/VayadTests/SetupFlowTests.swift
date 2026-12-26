import Foundation
import XCTest
@testable import Vayad

@MainActor final class SetupFlowTests: XCTestCase {
    func testPremiumHasFiveStepsAndAnEnd() {
        var flow = SetupFlow.premium(hasBusiness: false)
        XCTAssertEqual(flow.count, 5)
        XCTAssertTrue(flow.isFirst)
        var seen = [flow.step], numbers = [flow.number]
        while !flow.isLast {
            flow.forward()
            seen.append(flow.step)
            numbers.append(flow.number)
        }
        XCTAssertEqual(seen, [.use, .identity, .contact, .payment, .design, .done])
        XCTAssertEqual(numbers, [1, 2, 3, 4, 5, 5])
        flow.forward()
        XCTAssertEqual(flow.step, .done)
        XCTAssertFalse(flow.back(), "Everything is saved by then")
    }

    func testEveryStepGoesBackToTheOneBefore() {
        var flow = SetupFlow.premium(hasBusiness: true)
        XCTAssertEqual(flow.step, .identity, "A saved business starts with its details")
        XCTAssertTrue(flow.back())
        XCTAssertFalse(flow.isForward)
        XCTAssertEqual(flow.step, .use)
        XCTAssertFalse(flow.back())
    }

    func testFreeHasTwoShortSteps() {
        var flow = SetupFlow.free
        XCTAssertEqual(flow.count, 2)
        XCTAssertEqual(flow.progress, "Step 1 of 2")
        flow.forward()
        XCTAssertEqual(flow.step, .invoice)
        flow.forward()
        XCTAssertEqual(flow.step, .ready)
        XCTAssertTrue(flow.back())
    }

    func testTheGuideFollowsWhatIsMissing() {
        let flow = SetupFlow.premium(hasBusiness: false)
        XCTAssertNotEqual(flow.guide(hasChosen: false), flow.guide(hasChosen: true))
        for start in [SetupFlow.free, flow] {
            var flow = start
            while !flow.isLast {
                XCTAssertFalse(flow.guide().isEmpty)
                flow.forward()
            }
        }
    }

    func testSetupIsOfferedOnceForEachAccount() throws {
        let suite = "vayad-tests." + UUID().uuidString
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        let record = SetupRecord(defaults: defaults), one = UUID(), other = UUID()
        XCTAssertFalse(record.isDone(one))
        record.finish(one)
        record.finish(one)
        XCTAssertTrue(SetupRecord(defaults: defaults).isDone(one))
        XCTAssertFalse(record.isDone(other))
        XCTAssertEqual(defaults.stringArray(forKey: SetupRecord.key)?.count, 1)
        record.forget(one)
        XCTAssertFalse(record.isDone(one))
    }

    func testAnAddressMadeByAppleIsNotPrinted() throws {
        func person(_ email: String) throws -> AccountService.Person {
            try JSONDecoder().decode(AccountService.Person.self, from: Data("{\"id\":\"\(UUID())\",\"email\":\(email)}".utf8))
        }
        XCTAssertEqual(try person("\"dirk@nasrinai.example\"").shownEmail, "dirk@nasrinai.example")
        XCTAssertEqual(try person("\"abc@privaterelay.appleid.com\"").shownEmail, "")
        XCTAssertEqual(try person("null").shownEmail, "")
    }
}

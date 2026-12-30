import Foundation
import XCTest
@testable import Vayad

final class WeatherPermissionsTests: XCTestCase {
    func testAppRequestsOnlyForegroundApproximateLocationForWeather() throws {
        let info = try XCTUnwrap(Bundle.main.infoDictionary)
        #if os(iOS)
        let usage = try XCTUnwrap(info["NSLocationWhenInUseUsageDescription"] as? String)
        #else
        let usage = try XCTUnwrap(info["NSLocationUsageDescription"] as? String)
        #endif
        XCTAssertTrue(usage.contains("MET Norway"))
        XCTAssertTrue(usage.contains("approximate"))
        XCTAssertEqual(info["NSLocationDefaultAccuracyReduced"] as? Bool, true)
        XCTAssertNil(info["NSLocationTemporaryUsageDescriptionDictionary"])
        XCTAssertNil(info["NSLocationAlwaysUsageDescription"])
        XCTAssertNil(info["NSLocationAlwaysAndWhenInUseUsageDescription"])
        XCTAssertFalse((info["UIBackgroundModes"] as? [String] ?? []).contains("location"))
    }
}

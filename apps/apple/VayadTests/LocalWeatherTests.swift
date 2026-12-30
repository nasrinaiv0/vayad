import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import Vayad

/// Only synthetic outcomes. Do not instantiate Core Location or call a weather provider in tests.
@MainActor final class TestWeatherLocation: WeatherLocation {
    var authorized = true
    private(set) var starts = 0
    private(set) var active = false
    private(set) var stopped = false
    private(set) var deliver: ((WeatherLocationEvent) -> Void)?

    func start(_ receive: @escaping (WeatherLocationEvent) -> Void) {
        starts += 1
        deliver = receive
        active = true
    }
    func setActive(_ active: Bool) { self.active = active }
    func stop() { stopped = true; active = false; deliver = nil }
}

@MainActor final class LocalWeatherTests: XCTestCase {
    private let area = WeatherArea(latitude: 14.599, longitude: 120.984)!
    private let start = Date(timeIntervalSince1970: 1_767_225_600)

    private func fixture() throws -> WeatherForecast {
        let data = Data(#"""
        {"properties":{"timeseries":[
          {"time":"2026-01-01T00:00:00Z","data":{"next_1_hours":{"summary":{"symbol_code":"rain"}}}},
          {"time":"2026-01-01T01:00:00Z","data":{"next_6_hours":{"summary":{"symbol_code":"clearsky_night"}}}}
        ]}}
        """#.utf8)
        let response = try XCTUnwrap(HTTPURLResponse(url: area.request().url!, statusCode: 200, httpVersion: nil, headerFields: nil))
        return try WeatherForecast.read(data, response: response, now: start)
    }

    private func waitFor(_ condition: () -> Bool, file: StaticString = #filePath, line: UInt = #line) async {
        for _ in 0..<100 {
            if condition() { return }
            await Task.yield()
        }
        XCTAssertTrue(condition(), file: file, line: line)
    }

    func testOffUntilChosenAndOldPermissionCallbacksCannotStartAnotherSession() async throws {
        let first = TestWeatherLocation(), second = TestWeatherLocation()
        var sources = [first, second]
        let weather = LocalWeather(location: { sources.removeFirst() }, load: { _, _ in
            XCTFail("A canceled or denied request reached the forecast service")
            throw URLError(.cancelled)
        })
        XCTAssertEqual(weather.status, .off)
        XCTAssertEqual(sources.count, 2)
        weather.setEnabled(true)
        XCTAssertEqual(weather.status, .checking)
        let late = try XCTUnwrap(first.deliver)
        weather.stop()
        XCTAssertTrue(first.stopped)
        weather.setEnabled(true)
        late(.area(area))
        late(.denied)
        XCTAssertEqual(weather.status, .checking)
        second.deliver?(.denied)
        XCTAssertFalse(weather.enabled)
        XCTAssertTrue(second.stopped)
        XCTAssertEqual(weather.status, .denied)
        XCTAssertNil(weather.sky)
    }

    func testRefreshUsesTheSameAreaAndStopsOnPermissionLoss() async throws {
        let source = TestWeatherLocation()
        let report = try fixture()
        var now = start
        var calls = 0
        let weather = LocalWeather(location: { source }, now: { now }, load: { [area] received, previous in
            XCTAssertEqual(received, area)
            calls += 1
            XCTAssertNil(previous)
            return report
        })
        weather.setEnabled(true)
        source.deliver?(.area(area))
        await waitFor { weather.sky == .rain }
        weather.setForeground(false)
        XCTAssertFalse(source.active)
        now = start.addingTimeInterval(3700)
        weather.setForeground(true)
        XCTAssertEqual(weather.sky, .night)
        XCTAssertEqual(source.starts, 1)
        weather.setForeground(false)
        now = start.addingTimeInterval(12_000)
        source.authorized = false
        weather.setForeground(true)
        XCTAssertEqual(weather.status, .denied)
        XCTAssertNil(weather.sky)
        XCTAssertEqual(calls, 1)
        XCTAssertTrue(source.stopped)
    }

    func testMissingForecastAndLocationFailureUseDefaultBackground() async throws {
        let source = TestWeatherLocation()
        let weather = LocalWeather(location: { source }, load: { _, _ in throw URLError(.notConnectedToInternet) })
        weather.setEnabled(true)
        source.deliver?(.area(area))
        await waitFor { weather.status == .unavailable }
        XCTAssertNil(weather.sky)
        XCTAssertFalse(weather.enabled)
        weather.setEnabled(true)
        source.deliver?(.unavailable)
        XCTAssertEqual(weather.status, .unavailable)
        weather.stop()
        XCTAssertEqual(weather.status, .off)
    }

    func testStopCancelsAnInFlightRequestAndIgnoresItsLateResult() async throws {
        let source = TestWeatherLocation()
        let report = try fixture()
        var started = false, canceled = false
        let weather = LocalWeather(location: { source }, now: { self.start }, load: { _, _ in
            started = true
            do { try await Task.sleep(for: .seconds(30)) } catch { canceled = Task.isCancelled }
            return report
        })
        weather.setEnabled(true)
        source.deliver?(.area(area))
        await waitFor { started }
        weather.stop()
        await waitFor { canceled }
        XCTAssertNil(weather.sky)
        XCTAssertEqual(weather.status, .off)
        XCTAssertTrue(source.stopped)
    }

    func testGoingInactiveWhilePermissionIsOpenCannotSendLocation() async throws {
        let source = TestWeatherLocation()
        var calls = 0
        let weather = LocalWeather(location: { source }, load: { _, _ in
            calls += 1
            throw URLError(.cancelled)
        })
        weather.setEnabled(true)
        weather.setForeground(false)
        source.deliver?(.area(area))
        await Task.yield()
        XCTAssertEqual(calls, 0)
        source.authorized = false
        source.deliver?(.denied)
        weather.setForeground(true)
        XCTAssertEqual(weather.status, .denied)
        XCTAssertEqual(calls, 0)
    }
}

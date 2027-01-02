import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import XCTest
@testable import Vayad

final class WeatherForecastTests: XCTestCase {
    private let now = Date(timeIntervalSince1970: 1_767_225_600) // 1 January 2026 at 00:00 UTC
    private let modified = "Wed, 31 Dec 2025 23:30:00 GMT"

    func testOnlyTheRoundedLocationAndAppIdentityLeaveTheDevice() throws {
        let area = try XCTUnwrap(WeatherArea(latitude: 14.5995123, longitude: 120.9842123))
        let request = area.request()
        XCTAssertEqual(request.url?.absoluteString, "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=14.6&lon=121.0")
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertNil(request.httpBody)
        XCTAssertFalse(request.httpShouldHandleCookies)
        XCTAssertEqual(request.value(forHTTPHeaderField: "User-Agent"), "Vayad (support@nasrinai.com)")
        XCTAssertNil(request.value(forHTTPHeaderField: "Authorization"))
        XCTAssertNil(request.value(forHTTPHeaderField: "Cookie"))
        XCTAssertNil(request.value(forHTTPHeaderField: "Referer"))
        let south = try XCTUnwrap(WeatherArea(latitude: -33.8688, longitude: -151.2093))
        XCTAssertEqual(south.request().url?.query, "lat=-33.9&lon=-151.2")
        for invalid in [Double.nan, .infinity, -.infinity, -90.01, 90.01] {
            XCTAssertNil(WeatherArea(latitude: invalid, longitude: 0))
        }
        XCTAssertNil(WeatherArea(latitude: 0, longitude: -180.01))
        XCTAssertNil(WeatherArea(latitude: 0, longitude: 180.01))
    }

    func testRedirectsNeverLeaveTheWeatherService() {
        for unsafe in ["http://api.met.no", "https://api.met.no.evil.example", "https://api.met.no:444",
                       "https://visitor@api.met.no", "https://api.met.no@other.example"] {
            XCTAssertFalse(WeatherArea.allows(URL(string: unsafe + "/weatherapi/locationforecast/2.0/compact")))
        }
        XCTAssertTrue(WeatherArea.allows(URL(string: "https://api.met.no/weatherapi/locationforecast/2.0/compact/")))
    }

    func testOnlyKnownForecastsProduceConditions() {
        let cases: [(String, WeatherSky)] = [
            ("fair_day", .clear), ("clearsky_night", .night), ("fair_night", .night), ("partlycloudy_day", .cloud),
            ("fog", .cloud), ("heavyrain", .rain), ("lightrainshowers_night", .rain), ("sleet", .snow),
            ("snowshowers_day", .snow), ("heavyrainshowersandthunder_night", .storm), ("snowandthunder", .storm)
        ]
        for (symbol, sky) in cases { XCTAssertEqual(WeatherSky(symbol), sky, symbol) }
        for symbol in ["", "drain", "rainbow", "badsnow", "fairytale", "storm", "fog_unknown"] {
            XCTAssertNil(WeatherSky(symbol))
        }
    }

    func testMotionIsLimitedToPrecipitationInAnActiveAccessibleWindow() {
        for sky in [WeatherSky.rain, .storm, .snow] {
            XCTAssertTrue(sky.moves(active: true, reduced: false))
            XCTAssertFalse(sky.moves(active: false, reduced: false))
            XCTAssertFalse(sky.moves(active: true, reduced: true))
        }
        for sky in [WeatherSky.clear, .cloud, .night] {
            XCTAssertFalse(sky.moves(active: true, reduced: false))
        }
    }

    func testHourlyChangesUseCachedPeriodsAndTheProviderExpiry() throws {
        let data = Data(#"""
        {"properties":{"timeseries":[
          {"time":"2026-01-01T00:00:00Z","data":{"next_1_hours":{"summary":{"symbol_code":"rain"}},"next_6_hours":{"summary":{"symbol_code":"fog"}}}},
          {"time":"2026-01-01T01:00:00Z","data":{"next_6_hours":{"summary":{"symbol_code":"clearsky_night"}}}},
          {"time":"2026-01-01T07:00:00Z","data":{}}
        ]}}
        """#.utf8)
        let later = ["Last-Modified": modified, "Expires": "Thu, 01 Jan 2026 05:00:00 GMT"]
        let forecast = try WeatherForecast.read(data, response: response(200, headers: later), now: now)
        XCTAssertEqual(forecast.sky(at: now), .rain)
        XCTAssertEqual(forecast.nextUpdate(after: now), now.addingTimeInterval(3600))
        XCTAssertEqual(forecast.sky(at: now.addingTimeInterval(5400)), .night)
        XCTAssertEqual(forecast.nextRequest, now.addingTimeInterval(18_000))
        let area = try XCTUnwrap(WeatherArea(latitude: 14.6, longitude: 121))
        XCTAssertEqual(area.request(previous: forecast).value(forHTTPHeaderField: "If-Modified-Since"), modified)
        let renewed = try WeatherForecast.read(Data(), response: response(304), now: forecast.nextRequest, previous: forecast)
        XCTAssertEqual(renewed.sky(at: forecast.nextRequest), .night)
        XCTAssertEqual(renewed.nextRequest, forecast.nextRequest.addingTimeInterval(10_800))
        XCTAssertEqual(area.request(previous: renewed).value(forHTTPHeaderField: "If-Modified-Since"), modified)
    }

    func testWeatherStopsWhenTheLastKnownForecastEndsEvenIfTheCacheIsFresh() throws {
        let data = Data(#"""
        {"properties":{"timeseries":[
          {"time":"2026-01-01T00:00:00Z","data":{"next_1_hours":{"summary":{"symbol_code":"rain"}}}},
          {"time":"2026-01-01T02:00:00Z","data":{"next_1_hours":{"summary":{"symbol_code":"cloudy"}}}}
        ]}}
        """#.utf8)
        let forecast = try WeatherForecast.read(data, response: response(200), now: now)
        XCTAssertEqual(forecast.nextUpdate(after: now), now.addingTimeInterval(3600))
        XCTAssertNil(forecast.sky(at: now.addingTimeInterval(3600)))
    }

    func testInvalidOrMissingWeatherDoesNotPretendItIsSunny() throws {
        for text in ["{}", "not json", #"{"properties":{"timeseries":[]}}"#,
                     #"{"properties":{"timeseries":[{"time":"2026-01-01T00:00:00Z","data":{"next_1_hours":{"summary":{"symbol_code":"unknown"}}}}]}}"#] {
            XCTAssertThrowsError(try WeatherForecast.read(Data(text.utf8), response: response(200), now: now))
        }
        XCTAssertThrowsError(try WeatherForecast.read(Data(), response: response(304), now: now))
        XCTAssertThrowsError(try WeatherForecast.read(Data(), response: response(429), now: now))
    }

    private func response(_ status: Int, headers: [String: String] = [:]) -> HTTPURLResponse {
        HTTPURLResponse(url: URL(string: "https://api.met.no/weatherapi/locationforecast/2.0/compact")!,
                        statusCode: status, httpVersion: nil, headerFields: headers)!
    }
}

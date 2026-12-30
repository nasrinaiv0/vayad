import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The forecast client never sees a location object, an account or an invoice.
struct WeatherArea: Equatable, Sendable {
    private let latitude, longitude: String

    init?(latitude: Double, longitude: Double) {
        guard (-90...90).contains(latitude), (-180...180).contains(longitude) else { return nil }
        let locale = Locale(identifier: "en_US_POSIX")
        self.latitude = String(format: "%.1f", locale: locale, latitude)
        self.longitude = String(format: "%.1f", locale: locale, longitude)
    }

    func request(previous: WeatherForecast? = nil) -> URLRequest {
        let path = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
        var request = URLRequest(url: URL(string: path + "?lat=\(latitude)&lon=\(longitude)")!, timeoutInterval: 9)
        request.httpShouldHandleCookies = false
        request.setValue("Vayad (support@nasrinai.com)", forHTTPHeaderField: "User-Agent")
        request.setValue(previous?.modified, forHTTPHeaderField: "If-Modified-Since")
        return request
    }

    static func allows(_ url: URL?) -> Bool {
        guard let url else { return false }
        return url.scheme == "https" && url.host == "api.met.no" && (url.port == nil || url.port == 443)
            && url.user == nil && url.password == nil && url.path.hasPrefix("/weatherapi/locationforecast/")
    }
}

private final class ForecastRedirect: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
                    newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
        completionHandler(WeatherArea.allows(request.url) ? request : nil)
    }
}

enum WeatherSky: Equatable, Sendable {
    case clear, night, cloud, rain, snow, storm

    func moves(active: Bool, reduced: Bool) -> Bool {
        active && !reduced && (self == .rain || self == .storm || self == .snow)
    }

    init?(_ symbol: String) {
        let parts = symbol.components(separatedBy: "_")
        guard parts.count == 1 || (parts.count == 2 && ["day", "night", "polartwilight"].contains(parts[1])) else { return nil }
        let name = parts[0]
        switch name {
        case "clearsky", "fair": self = parts.last == "night" ? .night : .clear
        case "cloudy", "partlycloudy", "fog": self = .cloud
        default:
            // MET's published codes include both “light” and “lights” before snow and sleet.
            let precipitation = #"^(lights?|heavy)?(rain|snow|sleet)(showers)?(andthunder)?$"#
            guard name.range(of: precipitation, options: .regularExpression) != nil else { return nil }
            if name.hasSuffix("andthunder") { self = .storm }
            else { self = name.contains("rain") ? .rain : .snow }
        }
    }
}

/// Keep only the periods needed for the background. No response bodies or place history go to disk.
struct WeatherForecast: Sendable {
    private struct Period: Sendable {
        let from, until: Date
        let sky: WeatherSky
    }
    private let periods: [Period]
    fileprivate let modified: String?
    let nextRequest: Date

    func sky(at date: Date) -> WeatherSky? {
        periods.last { $0.from <= date && date < $0.until }?.sky
    }

    func nextUpdate(after date: Date) -> Date {
        let until = periods.last { $0.from <= date && date < $0.until }?.until
        return min(until ?? nextRequest, periods.first { $0.from > date }?.from ?? nextRequest, nextRequest)
    }

    static func load(_ area: WeatherArea, previous: WeatherForecast?) async throws -> Self {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.urlCache = nil
        configuration.httpCookieStorage = nil
        configuration.urlCredentialStorage = nil
        configuration.timeoutIntervalForResource = 12
        let session = URLSession(configuration: configuration, delegate: ForecastRedirect(), delegateQueue: nil)
        defer { session.invalidateAndCancel() }
        try Task.checkCancellation()
        let (data, reply) = try await session.data(for: area.request(previous: previous))
        try Task.checkCancellation()
        guard let response = reply as? HTTPURLResponse else { throw URLError(.badServerResponse) }
        return try read(data, response: response, now: Date(), previous: previous)
    }

    static func read(_ data: Data, response: HTTPURLResponse, now: Date, previous: WeatherForecast? = nil) throws -> Self {
        guard WeatherArea.allows(response.url), data.count <= 512 * 1024 else { throw URLError(.badServerResponse) }
        let dates = DateFormatter()
        dates.locale = Locale(identifier: "en_US_POSIX")
        dates.timeZone = TimeZone(secondsFromGMT: 0)
        dates.dateFormat = "EEE, dd MMM yyyy HH:mm:ss 'GMT'"
        // Locationforecast asks for at least three hours between requests outside the Nordic region.
        let minimum = now.addingTimeInterval(3 * 3600)
        let expires = response.value(forHTTPHeaderField: "Expires").flatMap(dates.date(from:))
        let next = max(minimum, expires ?? minimum)
        if response.statusCode == 304, let previous, previous.sky(at: now) != nil {
            return Self(periods: previous.periods, modified: previous.modified, nextRequest: next)
        }
        guard [200, 203].contains(response.statusCode) else { throw URLError(.badServerResponse) }
        let modified = response.value(forHTTPHeaderField: "Last-Modified").flatMap { value -> String? in
            guard let date = dates.date(from: value), date <= now, dates.string(from: date) == value else { return nil }
            return value
        }
        let decoder = JSONDecoder()
        decoder.dateDecodingStrategy = .iso8601
        let series = try decoder.decode(Report.self, from: data).properties.timeseries
        let periods = series.compactMap { entry -> Period? in
            let hour = entry.data.next_1_hours
            guard let symbol = (hour ?? entry.data.next_6_hours)?.summary.symbol_code, let sky = WeatherSky(symbol) else { return nil }
            return Period(from: entry.time, until: entry.time.addingTimeInterval(hour != nil ? 3600 : 21600), sky: sky)
        }
        let result = Self(periods: periods, modified: modified, nextRequest: next)
        guard result.sky(at: now) != nil else { throw URLError(.cannotParseResponse) }
        return result
    }

    private struct Report: Decodable {
        struct Properties: Decodable { let timeseries: [Entry] }
        struct Entry: Decodable { let time: Date; let data: Forecast }
        struct Forecast: Decodable { let next_1_hours, next_6_hours: Interval? }
        struct Interval: Decodable { let summary: Summary }
        struct Summary: Decodable { let symbol_code: String }
        let properties: Properties
    }
}

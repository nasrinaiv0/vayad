import Foundation
import Observation

enum WeatherLocationEvent {
    case area(WeatherArea), denied, unavailable
}

@MainActor protocol WeatherLocation: AnyObject {
    var authorized: Bool { get }
    func start(_ receive: @escaping (WeatherLocationEvent) -> Void)
    func setActive(_ active: Bool)
    func stop()
}

/// One opt-in per sign-in. Only the switch and the six backgrounds need to observe status.
@MainActor @Observable final class LocalWeather {
    enum Status: Equatable {
        case off, checking, denied, unavailable, ready(WeatherSky)
    }
    private(set) var status: Status = .off
    var sky: WeatherSky? {
        if case .ready(let sky) = status { return sky }
        return nil
    }
    var enabled: Bool { status == .checking || sky != nil }

    private let location: () -> any WeatherLocation
    private let now: () -> Date
    private let load: @MainActor (WeatherArea, WeatherForecast?) async throws -> WeatherForecast
    private var foreground = true
    private var source: (any WeatherLocation)?
    private var area: WeatherArea?
    private var forecast: WeatherForecast?
    private var work: Task<Void, Never>?

    init(location: @escaping () -> any WeatherLocation, now: @escaping () -> Date = Date.init,
         load: @escaping @MainActor (WeatherArea, WeatherForecast?) async throws -> WeatherForecast = WeatherForecast.load) {
        self.location = location
        self.now = now
        self.load = load
    }

    func setEnabled(_ enabled: Bool) {
        guard enabled else { stop(); return }
        guard foreground, source == nil else { return }
        status = .checking
        let source = location()
        self.source = source
        source.start { [weak self, weak source] event in
            guard let self, let source, self.source === source else { return }
            switch event {
            case .area(let place):
                guard self.area == nil else { return }
                self.area = place
                self.update()
            case .denied: self.finish(.denied)
            case .unavailable: self.finish(.unavailable)
            }
        }
    }

    /// The permission sheet itself can temporarily make a scene inactive.
    func setForeground(_ active: Bool) {
        guard foreground != active else { return }
        foreground = active
        work?.cancel()
        work = nil
        let hasArea = area != nil
        source?.setActive(active)
        if active, hasArea { update() }
    }

    func stop() { finish(.off) }

    private func finish(_ reason: Status) {
        work?.cancel()
        work = nil
        let old = source
        source = nil
        old?.stop()
        area = nil
        forecast = nil
        status = reason
    }

    private func update() {
        guard foreground, let area else { return }
        guard source?.authorized == true else { finish(.denied); return }
        let date = now()
        if let forecast, date < forecast.nextRequest {
            guard let sky = forecast.sky(at: date) else { finish(.unavailable); return }
            status = .ready(sky)
            let delay = forecast.nextUpdate(after: date).timeIntervalSince(date)
            work = Task { [weak self] in
                do { try await Task.sleep(for: .seconds(delay)) } catch { return }
                self?.update()
            }
            return
        }

        work = Task { [weak self, load, forecast] in
            guard !Task.isCancelled else { return }
            guard self?.source?.authorized == true else { self?.finish(.denied); return }
            do {
                let report = try await load(area, forecast)
                guard !Task.isCancelled, let self else { return }
                self.forecast = report
                self.update()
            } catch {
                if !Task.isCancelled { self?.finish(.unavailable) }
            }
        }
    }
}

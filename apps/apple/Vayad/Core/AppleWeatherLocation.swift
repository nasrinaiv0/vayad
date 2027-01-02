import CoreLocation
import Foundation

/// Constructed only after Local weather is turned on. One fix, then observe permission changes only.
@MainActor final class AppleWeatherLocation: NSObject, WeatherLocation, @preconcurrency CLLocationManagerDelegate {
    private let manager = CLLocationManager()
    private var receive: ((WeatherLocationEvent) -> Void)?
    private var timeout: Task<Void, Never>?
    private var active = false
    private var requested = false
    private var found = false
    private var asked = false

    var authorized: Bool {
        #if os(iOS)
        if manager.authorizationStatus == .authorizedWhenInUse { return true }
        #endif
        return manager.authorizationStatus == .authorizedAlways
    }

    func start(_ receive: @escaping (WeatherLocationEvent) -> Void) {
        self.receive = receive
        manager.desiredAccuracy = kCLLocationAccuracyReduced
        manager.delegate = self
        setActive(true)
    }

    func setActive(_ active: Bool) {
        self.active = active
        if active { checkPermission() }
        else { cancelFix() }
    }

    func stop() {
        receive = nil
        manager.delegate = nil
        setActive(false)
    }

    private func cancelFix() {
        timeout?.cancel()
        timeout = nil
        if requested { manager.stopUpdatingLocation() }
        requested = false
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) { checkPermission() }

    private func checkPermission() {
        guard receive != nil else { return }
        if !authorized && (found || manager.authorizationStatus != .notDetermined) {
            receive?(.denied)
            return
        }
        guard active, !found, !requested else { return }
        #if os(iOS)
        if manager.authorizationStatus == .notDetermined {
            if !asked { asked = true; manager.requestWhenInUseAuthorization() }
            return
        }
        #endif
        // macOS asks for permission when a location service is first used.
        requested = true
        manager.requestLocation()
        timeout = Task { [weak self] in
            do { try await Task.sleep(for: .seconds(15)) } catch { return }
            self?.receive?(.unavailable)
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard active, requested, !found else { return }
        guard authorized else { receive?(.denied); return }
        guard let point = locations.last, point.horizontalAccuracy >= 0,
              abs(point.timestamp.timeIntervalSinceNow) <= 900,
              let area = WeatherArea(latitude: point.coordinate.latitude, longitude: point.coordinate.longitude) else {
            receive?(.unavailable)
            return
        }
        found = true
        cancelFix()
        receive?(.area(area))
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard active, requested else { return }
        receive?((error as? CLError)?.code == .denied ? .denied : .unavailable)
    }
}

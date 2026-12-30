import SwiftUI

private struct WeatherSkyKey: EnvironmentKey { static let defaultValue: WeatherSky? = nil }

extension EnvironmentValues {
    var weatherSky: WeatherSky? {
        get { self[WeatherSkyKey.self] }
        set { self[WeatherSkyKey.self] = newValue }
    }
}

/// Only the five main pages use this background. The invoice and its preview stay untouched.
struct WeatherBackground: View {
    @Environment(\.weatherSky) private var sky
    @Environment(\.scenePhase) private var phase
    @Environment(\.colorSchemeContrast) private var contrast
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency
    @AppStorage("vayad.reduceMotion") private var lessMotion = false

    var body: some View {
        ZStack {
            Look.canvas
            if let sky, contrast != .increased {
                sky.tint.opacity(0.08)
                if !reduceTransparency, sky.moves(active: phase == .active, reduced: reduceMotion || lessMotion) {
                    FallingWeather(snow: sky == .snow)
                }
            }
        }
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private extension WeatherSky {
    /// The same six tints as weather.css.
    var tint: Color {
        switch self {
        case .clear: Color(red: 255/255, green: 198/255, blue: 51/255)
        case .cloud: Color(red: 151/255, green: 182/255, blue: 194/255)
        case .rain: Color(red: 71/255, green: 126/255, blue: 212/255)
        case .night: Color(red: 79/255, green: 91/255, blue: 210/255)
        case .storm: Color(red: 78/255, green: 105/255, blue: 146/255)
        case .snow: Color(red: 149/255, green: 217/255, blue: 255/255)
        }
    }
}

/// A single repeating layer moves behind the cards. No animation work on a still or hidden page.
private struct FallingWeather: View {
    let snow: Bool
    private let period: CGFloat = 180

    var body: some View {
        let pattern = Canvas { context, size in
            var marks = Path()
            for top in stride(from: CGFloat.zero, to: size.height, by: period) {
                for left in stride(from: CGFloat.zero, to: size.width, by: period) {
                    for index in 0..<(snow ? 12 : 7) {
                        let x = left + CGFloat((index * 73 + 24) % 160)
                        let y = top + CGFloat((index * 47 + 11) % 150)
                        if snow {
                            let diameter: CGFloat = index.isMultiple(of: 3) ? 3 : 2
                            marks.addEllipse(in: CGRect(x: x, y: y, width: diameter, height: diameter))
                        } else {
                            marks.move(to: CGPoint(x: x + 6, y: y))
                            marks.addLine(to: CGPoint(x: x, y: y + 24))
                        }
                    }
                }
            }
            if snow { context.fill(marks, with: .color(WeatherSky.snow.tint.opacity(0.45))) }
            else { context.stroke(marks, with: .color(WeatherSky.rain.tint.opacity(0.16)), lineWidth: 1) }
        }
        TimelineView(.animation(minimumInterval: 1.0 / 20.0)) { tick in
            let seconds = tick.date.timeIntervalSinceReferenceDate
            let progress = CGFloat((seconds / (snow ? 14 : 4)).truncatingRemainder(dividingBy: 1))
            pattern
                .padding(.vertical, -period)
                .padding(.horizontal, -16)
                .offset(x: snow ? 12 * CGFloat(sin(seconds / 4)) : 0, y: period * progress)
        }
        .clipped()
    }
}

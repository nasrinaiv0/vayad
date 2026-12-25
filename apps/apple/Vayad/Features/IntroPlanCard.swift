import SwiftUI

/// A step's words. The payment's card fills from its circle too, and the last step is crossed out.
struct IntroPlanCard: View {
    let stop: IntroStop
    let moment: IntroStopMoment
    let time: TimeInterval
    let unit: Double
    /// The line above it is gone first.
    private var cancelled: Double { IntroPlanClock.cancels + 0.3 }

    var body: some View {
        ZStack {
            words.foregroundStyle(.white).opacity(0.5 + 0.5 * moment.bright)
                .background(Color(white: 0.11), in: shape)
            if stop.id == .paid, let hit = stop.run?.upperBound {
                let swept = IntroMotion.inOut(IntroMotion.ramp(time, from: hit + 0.22, for: 0.52))
                words.foregroundStyle(Color(red: 0.11, green: 0.102, blue: 0.012)).background(Color("AccentColor"), in: shape)
                    .mask(alignment: .leading) { Rectangle().scaleEffect(x: swept, anchor: .leading) }
            }
        }
        .frame(height: 6 * unit)
        .offset(x: -1.6 * unit * (1 - moment.card))
        .opacity(moment.card)
    }

    private var shape: RoundedRectangle { RoundedRectangle(cornerRadius: 1.3 * unit, style: .continuous) }

    private var words: some View {
        VStack(alignment: .leading, spacing: 0) {
            if stop.id == .after { dropped } else {
                Text(stop.label).font(title)
                Text(stop.when).font(detail).opacity(0.76)
            }
        }
        .lineLimit(1).minimumScaleFactor(0.8)
        .padding(.horizontal, 1.2 * unit).padding(.vertical, 0.8 * unit)
        .frame(width: 15.2 * unit, alignment: .leading)
    }

    @ViewBuilder private var dropped: some View {
        let gone = IntroMotion.ramp(time, from: cancelled, for: 0.22), named = IntroMotion.ramp(time, from: cancelled + 0.16, for: 0.3)
        Text(stop.label).font(title)
            .overlay(alignment: .leading) {
                Capsule().frame(height: 0.16 * unit).scaleEffect(x: IntroMotion.inOut(IntroMotion.ramp(time, from: cancelled, for: 0.42)), anchor: .leading)
            }
            .opacity(0.62)
        ZStack(alignment: .leading) {
            Text(stop.when).opacity(0.62 * (1 - gone))
            Text("Cancelled").opacity(0.76 * named)
        }
        .font(detail)
    }

    private var title: Font { .system(size: 1.6 * unit, weight: .bold, design: .rounded) }
    private var detail: Font { .system(size: 1.22 * unit, weight: .medium, design: .rounded) }
}

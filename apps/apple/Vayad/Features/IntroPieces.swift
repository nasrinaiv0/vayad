import SwiftUI

/// The made-up invoice in one of three looks. Sizes follow the stage, because the words here are part of the picture.
struct IntroLeaf: View {
    enum Look { case plain, calm, bold }
    let look: Look
    let unit: CGFloat
    /// How much of the client, the item, its amount and the total has been written.
    var ink: [CGFloat] = [1, 1, 1, 1]

    private static let lemon = Color("AccentColor")
    private static let olive = Color(red: 0.302, green: 0.286, blue: 0)
    private var quiet: Color { Color(white: 0.4) }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            heading
            client.frame(maxWidth: .infinity, alignment: look == .calm ? .center : .leading)
                .padding(.horizontal, 1.5 * unit).padding(.top, unit).padding(.bottom, 1.6 * unit)
            Rectangle().fill(look == .calm ? Self.olive.opacity(0.25) : Color(white: 0.89)).frame(height: max(0.5, 0.08 * unit)).padding(.horizontal, 1.5 * unit)
            row.padding(.horizontal, 1.5 * unit).padding(.vertical, unit)
            total.padding(.horizontal, 1.5 * unit).padding(.top, 0.4 * unit)
            VStack(alignment: .leading, spacing: 0.7 * unit) {
                Capsule().frame(width: 11 * unit, height: 0.42 * unit)
                Capsule().frame(width: 7.4 * unit, height: 0.42 * unit)
            }
            .foregroundStyle(Color(white: 0.9)).padding(.horizontal, 1.5 * unit).padding(.top, 2.6 * unit)
            Spacer(minLength: 0)
        }
        .frame(width: 21 * unit, height: 28 * unit)
        .foregroundStyle(Color(white: 0.09))
        .background(look == .calm ? Color(red: 0.992, green: 0.988, blue: 0.953) : .white)
        .overlay {
            if look == .calm {
                RoundedRectangle(cornerRadius: 0.3 * unit).stroke(Self.olive.opacity(0.35), lineWidth: max(0.5, 0.08 * unit)).padding(0.7 * unit)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 0.7 * unit, style: .continuous))
    }

    private func font(_ size: CGFloat, _ weight: Font.Weight) -> Font {
        .system(size: size * unit, weight: weight, design: .rounded).monospacedDigit()
    }

    private var heading: some View {
        let layout = look == .calm ? AnyLayout(VStackLayout(spacing: 0.2 * unit)) : AnyLayout(HStackLayout(spacing: 0))
        return layout {
            if look == .calm { Text("Invoice").font(font(1.05, .semibold)) }
            HStack(spacing: 0.6 * unit) {
                if look != .plain { Image(systemName: "moon.fill").font(font(1.5, .bold)) }
                Text(IntroExample.sender).font(font(1.5, .heavy))
            }
            if look != .calm {
                Spacer(minLength: 0)
                Text("Invoice").font(font(1.05, .semibold))
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 1.5 * unit).padding(.top, 1.9 * unit).padding(.bottom, (look == .bold ? 1.9 : 1.3) * unit)
        .foregroundStyle(look == .bold ? Self.lemon : look == .calm ? Self.olive : Color(white: 0.09))
        .background(look == .bold ? Color(white: 0.067) : .clear)
    }

    private var client: some View {
        VStack(alignment: look == .calm ? .center : .leading, spacing: 0.1 * unit) {
            Text("Bill to").font(font(0.92, .medium)).foregroundStyle(quiet)
            Text(IntroExample.client).font(font(1.3, .bold)).modifier(Written(ink[0]))
        }
    }

    private var row: some View {
        HStack {
            VStack(alignment: .leading, spacing: 0.1 * unit) {
                Text(IntroExample.item).font(font(1.05, .semibold))
                Text(IntroExample.detail).font(font(0.96, .medium)).foregroundStyle(quiet)
            }.modifier(Written(ink[1]))
            Spacer(minLength: 0)
            Text(IntroExample.total).font(font(1.05, .bold)).modifier(Written(ink[2]))
        }
    }

    private var total: some View {
        HStack {
            Text("Total").font(font(1.15, .bold))
            Spacer(minLength: 0)
            Text(IntroExample.total).font(font(1.29, .bold)).modifier(Written(ink[3]))
        }
        .padding(.horizontal, unit).padding(.vertical, 0.9 * unit)
        .background(look == .bold ? Self.lemon : look == .plain ? Color(white: 0.945) : .clear,
                    in: RoundedRectangle(cornerRadius: 0.6 * unit, style: .continuous))
        .overlay(alignment: .top) { if look == .calm { Rectangle().fill(Self.olive).frame(height: max(1, 0.16 * unit)) } }
    }

    /// Ink that arrives from the left.
    private struct Written: ViewModifier {
        let amount: CGFloat
        init(_ amount: CGFloat) { self.amount = amount }
        func body(content: Content) -> some View {
            content.opacity(amount).mask(alignment: .leading) { Rectangle().scaleEffect(x: amount, anchor: .leading) }
        }
    }
}

/// A light runs down the plan, passes the reminder and stops when the invoice is paid.
struct IntroPlan: View {
    let time: TimeInterval
    let unit: CGFloat

    var body: some View {
        let line = IntroMotion.out(IntroMotion.ramp(time, from: 0.38, for: 0.9))
        let run = IntroMotion.ramp(time, from: 1.2, for: 3)
        let done = IntroMotion.spring(IntroMotion.ramp(time, from: 4.05, for: 0.52))
        let light = CGFloat(1 + IntroMotion.track(run, [(0, 0), (0.42, 11), (0.56, 11), (1, 22)])) * unit
        ZStack(alignment: .topLeading) {
            Capsule().fill(Color.white.opacity(0.28)).frame(width: 0.2 * unit, height: 22 * unit)
                .scaleEffect(y: line, anchor: .top).offset(x: 1.45 * unit, y: 1.8 * unit)
            Circle().fill(Color("AccentColor")).frame(width: 1.6 * unit, height: 1.6 * unit)
                .shadow(color: Color("AccentColor").opacity(0.7), radius: unit)
                .offset(x: 0.75 * unit, y: light)
                .opacity(min(1, run * 12))
            stop(0, "Due date", "28 February", 0.52)
            stop(1, "Remind", "3 days late, still unpaid", 0.72)
            stop(2, "Stop", "Paid in full", 0.92, done: done)
        }
        .frame(width: 15 * unit, height: 28 * unit, alignment: .topLeading)
    }

    private func stop(_ index: Int, _ title: String, _ detail: String, _ from: Double, done: Double = 0) -> some View {
        let enter = IntroMotion.out(IntroMotion.ramp(time, from: from, for: 0.56))
        let last = index == 2
        let top = (CGFloat(index) * 11 + CGFloat(1.4 * (1 - enter))) * unit
        return HStack(spacing: 1.1 * unit) {
            ZStack {
                Circle().fill(.black).overlay(Circle().strokeBorder(last ? Color("AccentColor") : Color(white: 0.54), lineWidth: 0.28 * unit))
                    .scaleEffect(0.55)
                if last {
                    Circle().fill(Color("AccentColor")).overlay {
                        Image(systemName: "checkmark").font(.system(size: 1.4 * unit, weight: .black)).foregroundStyle(.black)
                    }.scaleEffect(done)
                }
            }
            .frame(width: 3.1 * unit, height: 3.1 * unit)
            VStack(alignment: .leading, spacing: 0) {
                Text(title).font(.system(size: 1.75 * unit, weight: .bold, design: .rounded))
                Text(detail).font(.system(size: 1.22 * unit, weight: .medium, design: .rounded)).foregroundStyle(Color(white: 0.74))
            }
        }
        .foregroundStyle(.white)
        .offset(y: top)
        .opacity(enter)
    }
}

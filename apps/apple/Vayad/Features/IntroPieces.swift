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

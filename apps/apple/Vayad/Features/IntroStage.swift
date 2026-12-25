import SwiftUI

/// One moment of the film. The sheet never leaves the stage: the camera moves around it, it is written, restyled and
/// planned, and at the end it folds into the paper plane. All of it is decoration, described by the scene's words.
struct IntroStage: View {
    let scene: IntroScene
    let from: IntroScene
    let time: TimeInterval
    /// Reduced motion: scenes are drawn finished, and the camera is already in place.
    var still = false

    var body: some View {
        GeometryReader { bounds in
            // The stage is 36 by 42 units, as large as the space allows.
            let unit = min(bounds.size.width / 36, bounds.size.height / 42)
            ZStack(alignment: .topLeading) {
                Color.clear
                if scene == .open { opening(unit) }
                if scene == .share { ending(unit) } else { sheet(unit) }
                if scene == .plan { IntroPlan(time: time, unit: unit) }
            }
            .frame(width: 36 * unit, height: 42 * unit)
            .position(x: bounds.size.width / 2, y: bounds.size.height / 2)
        }
        .accessibilityHidden(true)
        .environment(\.layoutDirection, .leftToRight)
    }

    /// The camera never stands still: under its moves from scene to scene runs one slow turn from the first to the last.
    private var camera: IntroPose {
        guard !still else { return scene.camera }
        var pose = from.camera.toward(scene.camera, IntroMotion.out(IntroMotion.ramp(time, from: 0, for: 1.3)))
        let along = min(1, (scene.starts + time) / 36)
        pose.tilt += 1.2 - 2.2 * along
        pose.turn += 5.6 * along - 2.6
        return pose
    }

    private func sheet(_ unit: CGFloat) -> some View {
        let reached = scene.rawValue
        func ink(_ from: Double) -> CGFloat {
            scene == .write ? CGFloat(IntroMotion.out(IntroMotion.ramp(time, from: from, for: 0.56))) : reached > 1 ? 1 : 0
        }
        func sweep(_ from: Double) -> CGFloat {
            scene == .style ? CGFloat(IntroMotion.inOut(IntroMotion.ramp(time, from: from, for: 0.98))) : reached > 2 ? 1 : 0
        }
        let calm = sweep(1.1), bold = sweep(3)
        return ZStack {
            IntroLeaf(look: .plain, unit: unit, ink: [ink(1), ink(1.8), ink(2.5), ink(3.4)])
            if calm > 0 { IntroLeaf(look: .calm, unit: unit).clipShape(IntroSweep(progress: calm)) }
            if bold > 0 { IntroLeaf(look: .bold, unit: unit).clipShape(IntroSweep(progress: bold)) }
            if scene == .plan { paid(unit) }
        }
        .modifier(IntroProjection(lens: IntroLens(pose: camera), unit: unit))
        .opacity(camera.opacity)
        .offset(x: 7.5 * unit, y: 6 * unit)
    }

    /// The money arrives: a stamp on the sheet itself, so it turns with the paper.
    private func paid(_ unit: CGFloat) -> some View {
        let stamp = IntroMotion.ramp(time, from: IntroPlanClock.money, for: 0.46), away = 1 - IntroMotion.spring(stamp)
        return HStack(spacing: 0.5 * unit) {
            Image(systemName: "checkmark").font(.system(size: 1.3 * unit, weight: .heavy))
            Text("Paid").font(.system(size: 1.7 * unit, weight: .bold, design: .rounded))
        }
        .foregroundStyle(Color("AccentColor"))
        .padding(.leading, unit).padding(.trailing, 1.3 * unit).padding(.vertical, 0.48 * unit)
        .background(Color(white: 0.067), in: Capsule())
        .scaleEffect(1 + 0.9 * away).rotationEffect(.degrees(-10 * away)).opacity(min(1, stamp * 2))
        .padding(.trailing, 2.4 * unit).padding(.bottom, 3.2 * unit)
        .frame(width: 21 * unit, height: 28 * unit, alignment: .bottomTrailing)
    }

    private func opening(_ unit: CGFloat) -> some View {
        let enter = IntroMotion.ramp(time, from: 0.38, for: 0.9)
        let rise = IntroMotion.spring(enter)
        let breath = still ? 0 : sin(max(0, time - 1.3) * 1.85) * 0.8
        let flown = IntroMotion.ramp(time, from: 0.5, for: 1.7)
        func path(_ stops: [(at: Double, value: Double)]) -> CGFloat { CGFloat(IntroMotion.track(flown, stops)) }
        let foxTop: CGFloat = CGFloat(11.5 + 9 * (1 - rise)) * unit
        let size: CGFloat = path([(0, 0.34), (0.55, 0.8), (0.8, 1.08), (1, 1)])
        let turn: Double = IntroMotion.track(flown, [(0, -18), (0.55, -52), (0.8, -24), (1, 0)])
        let left: CGFloat = path([(0, -9), (0.55, 22), (0.8, 16), (1, 13)]) * unit
        let top: CGFloat = path([(0, 26), (0.55, 9), (0.8, -1.2), (1, 0)]) * unit
        return ZStack(alignment: .topLeading) {
            Image("VayadFox").resizable().scaledToFit()
                .frame(width: 29 * unit, height: 29 * unit)
                .scaleEffect(0.86 + 0.14 * rise, anchor: .bottom)
                .rotationEffect(.degrees(breath), anchor: .bottom)
                .offset(x: 3.5 * unit, y: foxTop)
                .opacity(min(1, enter * 2))
            VayadMark()
                .frame(width: 10 * unit, height: 10 * unit)
                .scaleEffect(size)
                .rotationEffect(.degrees(turn))
                .offset(x: left, y: top)
                .opacity(min(1, flown * 6))
        }
    }

    private func ending(_ unit: CGFloat) -> some View {
        let share = IntroShare(time: time)
        let tag = IntroMotion.out(IntroMotion.ramp(time, from: 0.5, for: 0.52)) * (1 - IntroMotion.ramp(time, from: 1.7, for: 0.26))
        func wing(_ side: IntroWing.Side, _ hinge: Double, _ shade: Color) -> some View {
            IntroLeaf(look: .bold, unit: unit)
                .overlay(shade.opacity(share.shade))
                .clipShape(IntroWing(side: side, fold: share.fold))
                .modifier(IntroProjection(lens: IntroLens(pose: camera.toward(share.body, share.fold), hinge: hinge, flight: share.flight), unit: unit))
        }
        return ZStack(alignment: .topLeading) {
            wing(.right, share.right, Color(red: 0.89, green: 0.847, blue: 0.22)).offset(x: 7.5 * unit, y: 6 * unit)
            wing(.left, share.left, .white).offset(x: 7.5 * unit, y: 6 * unit)
            HStack(spacing: 0.5 * unit) {
                Text("PDF")
                Image(systemName: "checkmark").foregroundStyle(Color("AccentColor"))
            }
            .font(.system(size: 1.5 * unit, weight: .bold, design: .rounded)).foregroundStyle(.white)
            .padding(.horizontal, 1.2 * unit).padding(.vertical, 0.45 * unit)
            .background(Color.white.opacity(0.14), in: Capsule())
            .offset(x: 21.2 * unit, y: 1.8 * unit)
            .opacity(tag)
        }
    }
}

/// Shows a sheet as the camera sees it. SwiftUI's transform takes the plane's own projection.
private struct IntroProjection: ViewModifier {
    let lens: IntroLens
    let unit: CGFloat

    func body(content: Content) -> some View { content.projectionEffect(transform) }

    private var transform: ProjectionTransform {
        let rows = lens.rows.map { $0.map { CGFloat($0) } }
        var t = ProjectionTransform()
        // The lens works in stage units, and SwiftUI in points.
        t.m11 = rows[0][0]; t.m21 = rows[0][1]; t.m31 = rows[0][2] * unit
        t.m12 = rows[1][0]; t.m22 = rows[1][1]; t.m32 = rows[1][2] * unit
        t.m13 = rows[2][0] / unit; t.m23 = rows[2][1] / unit; t.m33 = rows[2][2]
        return t
    }
}

/// A slanted edge that crosses the sheet as a new look is drawn.
private struct IntroSweep: Shape {
    let progress: CGFloat
    func path(in rect: CGRect) -> Path {
        let edge = rect.width * 1.3 * progress, slant = rect.width * 0.3
        return Path { p in
            p.addLines([CGPoint(x: -slant, y: 0), CGPoint(x: edge, y: 0), CGPoint(x: edge - slant, y: rect.height), CGPoint(x: -slant, y: rect.height)])
            p.closeSubpath()
        }
    }
}

/// Half of the sheet, narrowing into one wing of the plane.
private struct IntroWing: Shape {
    enum Side { case left, right }
    let side: Side
    let fold: Double

    func path(in rect: CGRect) -> Path {
        let middle = rect.midX, t = CGFloat(fold)
        // Half a point of overlap hides the seam while the sheet is flat.
        let out: CGFloat = side == .left ? -1 : 1, seam = -out * 0.5
        let top = middle * (1 - t), tail = middle * (1 - (side == .left ? 0.1 : 0.14) * t)
        return Path { p in
            p.addLines([CGPoint(x: middle + seam, y: 0), CGPoint(x: middle + out * top, y: 0),
                        CGPoint(x: middle + out * tail, y: rect.height), CGPoint(x: middle + seam, y: rect.height * (1 - 0.12 * t))])
            p.closeSubpath()
        }
    }
}

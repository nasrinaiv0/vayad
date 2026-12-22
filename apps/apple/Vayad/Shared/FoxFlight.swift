import Foundation

/// A single lap in percentages of the stage. The plane banks beside the fox
/// and clears its ears before crossing. Keep the route in step with fox-chase.css.
struct FoxFlight {
    let fox: CGRect
    let plane: CGPoint
    let wing: CGFloat
    let angle: CGFloat

    private typealias Stop = (time: CGFloat, fox: CGFloat, x: CGFloat, y: CGFloat, angle: CGFloat)
    private static let route: [Stop] = [
        (0, 0, 20, 15, 1),
        (5, 0, 24, 15, 16),
        (8, 0, 30, 18, 33),
        (11, 0.8, 34, 30, 59),
        (14, 3.5, 38, 38, 37),
        (16, 5.5, 39.5, 37, 0),
        (18, 7.5, 39.5, 28, -54),
        (20, 9.5, 38, 16, -107),
        (22, 13.5, 34, 14, -131),
        (26, 21, 26, 14.5, -145),
        (30, 25.5, 17, 15.5, -151),
        (32, 26, 12, 16, -150),
        (34, 25.5, 6.5, 15.5, -148),
        (38, 22, -5, 14, -152),
        (42, 16, -16, 16, -160),
        (46, 8, -27, 29, -170),
        (49, 1.5, -34.5, 39, -154),
        (51, -3, -38.5, 38, -119),
        (53, -7.5, -40, 30, -85),
        (55, -11.5, -39.5, 16, -44),
        (57, -16.5, -36, 14, -15),
        (60, -22.5, -30, 14.5, 1),
        (63, -25.5, -23, 15.5, 10),
        (65, -26, -18, 16, 12),
        (67, -25.5, -13, 15.5, 14),
        (71, -23, -2, 14, 14),
        (75, -18, 9, 15, 17),
        (78, -13.5, 16, 16, 35),
        (82, -7.5, 23.5, 25, 55),
        (85, -3.6, 28.5, 30, 26),
        (88, -1, 31, 28, -28),
        (91, 0, 29.5, 16, -80),
        (94, 0, 24, 14, -87),
        (97, 0, 20.3, 14.5, -38),
        (100, 0, 20, 15, 1),
    ]

    init(progress: CGFloat, size: CGSize) {
        let t = min(1, max(0, progress)) * 100
        let end = Self.route.firstIndex { $0.time >= t } ?? Self.route.count - 1
        let a = Self.route[max(0, end - 1)]
        let b = Self.route[end]
        let mix = end == 0 ? 0 : (t - a.time) / (b.time - a.time)
        func lerp(_ a: CGFloat, _ b: CGFloat) -> CGFloat { a + (b - a) * mix }
        let side = min(size.height * 0.68, size.width * 0.40)
        fox = CGRect(x:size.width * (0.5 + lerp(a.fox, b.fox) / 100) - side / 2,
                     y:size.height * 0.99 - side, width:side, height:side)
        plane = CGPoint(x:size.width * (0.5 + lerp(a.x, b.x) / 100), y:size.height * lerp(a.y, b.y) / 100)
        wing = side * 0.27
        angle = lerp(a.angle, b.angle)
    }
}

import CoreGraphics
import Foundation
import ImageIO

/// A logo ready for the page: without empty edges, and as a fine drawing for the faint picture behind the words.
/// The web app (logoMark.ts) and the PDF read a logo with the same numbers.
struct LogoMark {
    let logo: CGImage
    /// The logo's lines, to be drawn in one colour. A long logo is mostly words and has none.
    let lines: CGImage?
    /// A light logo without its own background needs a dark ground.
    let isLight: Bool

    init?(_ picture: CGImage) {
        guard let pixels = Pixels(picture) else { return nil }
        let found = pixels.trace()
        let area = CGRect(x: found.left, y: found.top, width: found.right - found.left + 1, height: found.bottom - found.top + 1)
        guard let cut = picture.cropping(to: area) else { return nil }
        logo = cut
        isLight = found.isLight
        let isLong = area.width > area.height * 2.2 || area.height > area.width * 3.3
        lines = isLong ? nil : Self.engrave(cut, isLight: found.isLight)
    }

    /// Draws the logo at one size on plain ground, with room around it for the outermost line.
    private static func engrave(_ logo: CGImage, isLight: Bool) -> CGImage? {
        let drawn = 256.0, room = 2, scale = drawn / Double(max(logo.width, logo.height))
        let width = max(1, Int((Double(logo.width) * scale).rounded())), height = max(1, Int((Double(logo.height) * scale).rounded()))
        guard let page = CGContext(data: nil, width: width + 2 * room, height: height + 2 * room, bitsPerComponent: 8, bytesPerRow: 0,
                                   space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        page.setFillColor(CGColor(gray: isLight ? 0 : 1, alpha: 1))
        page.fill(CGRect(x: 0, y: 0, width: page.width, height: page.height))
        page.interpolationQuality = .medium
        page.draw(logo, in: CGRect(x: room, y: room, width: width, height: height))
        return page.makeImage().flatMap(Pixels.init)?.engraved()
    }

    /// Reading a logo takes a moment, and every page on the screen shows the same one.
    @MainActor private static var last: (address: String, mark: LogoMark?)?

    @MainActor static func of(_ address: String) -> LogoMark? {
        if let last, last.address == address { return last.mark }
        let mark = DraftImage.logo(address).flatMap(picture).flatMap(LogoMark.init)
        last = (address, mark)
        return mark
    }

    @MainActor private static var lastBackground: (address: String, picture: CGImage?)?

    /// The picture behind a design.
    @MainActor static func background(_ address: String) -> CGImage? {
        if let lastBackground, lastBackground.address == address { return lastBackground.picture }
        let shown = DraftImage.background(address).flatMap(picture)
        lastBackground = (address, shown)
        return shown
    }

    private static func picture(_ data: Data) -> CGImage? {
        CGImageSourceCreateWithData(data as CFData, nil).flatMap { CGImageSourceCreateImageAtIndex($0, 0, nil) }
    }
}

/// The colours of a small picture, one byte for red, green, blue and opacity.
private struct Pixels {
    struct Found {
        let left, top, right, bottom: Int
        let isLight: Bool
    }

    let width, height: Int
    private var bytes: [UInt8]

    init?(_ picture: CGImage) {
        (width, height) = (picture.width, picture.height)
        guard (1...1024).contains(width), (1...1024).contains(height) else { return nil }
        bytes = [UInt8](repeating: 0, count: width * height * 4)
        let drawn = bytes.withUnsafeMutableBytes { room -> Bool in
            guard let page = CGContext(data: room.baseAddress, width: picture.width, height: picture.height, bitsPerComponent: 8, bytesPerRow: picture.width * 4,
                                       space: CGColorSpace(name: CGColorSpace.sRGB) ?? CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return false }
            page.draw(picture, in: CGRect(x: 0, y: 0, width: picture.width, height: picture.height))
            return true
        }
        guard drawn else { return nil }
    }

    private struct Dot {
        let red, green, blue, alpha: Int

        /// The largest difference in one of the three colours.
        func away(from other: Dot) -> Int { max(abs(red - other.red), abs(green - other.green), abs(blue - other.blue)) }
    }

    private func dot(_ x: Int, _ y: Int) -> Dot {
        let start = (y * width + x) * 4, alpha = Int(bytes[start + 3])
        // The colours were stored already dimmed by their opacity.
        func colour(_ part: Int) -> Int { alpha == 0 ? 0 : min(255, Int(bytes[start + part]) * 255 / alpha) }
        return Dot(red: colour(0), green: colour(1), blue: colour(2), alpha: alpha)
    }

    /// The one colour behind the logo, when it fills the corners or the middle of every side.
    private func ground() -> Dot? {
        let right = width - 1, bottom = height - 1, x = width / 2, y = height / 2
        for spots in [[(0, 0), (right, 0), (0, bottom), (right, bottom)], [(x, 0), (x, bottom), (0, y), (right, y)]] {
            let found = spots.map { dot($0.0, $0.1) }
            if found.allSatisfy({ $0.alpha >= 250 && $0.away(from: found[0]) <= 24 }) { return found[0] }
        }
        return nil
    }

    /// Where the logo is: its transparency, or whatever differs from the colour behind it.
    func trace() -> Found {
        let behind = ground()
        // A coloured tile keeps its edges. Empty or white space around a logo doesn't count towards its size.
        let isTile = behind.map { min($0.red, $0.green, $0.blue) < 235 } ?? false
        var sum = 0.0, count = 0.0
        var left = width, top = height, right = -1, bottom = -1
        for y in 0..<height {
            for x in 0..<width {
                let dot = dot(x, y)
                if dot.alpha >= 128 {
                    sum += Double(dot.red) * 0.299 + Double(dot.green) * 0.587 + Double(dot.blue) * 0.114
                    count += 1
                }
                let ink = (behind.map { min(255, dot.away(from: $0) * 3) } ?? 255) * dot.alpha / 255
                guard (isTile ? dot.alpha : ink) >= 24 else { continue }
                (left, top, right, bottom) = (min(left, x), min(top, y), max(right, x), max(bottom, y))
            }
        }
        if right < 0 { (left, top, right, bottom) = (0, 0, width - 1, height - 1) }
        return Found(left: left, top: top, right: right, bottom: bottom, isLight: behind == nil && count > 0 && sum / count > 200)
    }

    /// The lines in white, each as clear as it is strong.
    func engraved() -> CGImage? {
        let lines = LogoLines.edges(bytes, width: width, height: height).flatMap { [$0, $0, $0, $0] }
        return CGDataProvider(data: Data(lines) as CFData).flatMap {
            CGImage(width: width, height: height, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: width * 4, space: CGColorSpaceCreateDeviceRGB(),
                    bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue), provider: $0, decode: nil,
                    shouldInterpolate: true, intent: .defaultIntent)
        }
    }
}

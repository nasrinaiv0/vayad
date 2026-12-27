import CoreGraphics
import CoreImage
import CoreImage.CIFilterBuiltins

/// Draws a QR code from its text. Nothing about it leaves the device.
@MainActor enum QRPicture {
    private static var drawn: [String: CGImage] = [:]
    private static let artist = CIContext()

    /// One dot for each square, so draw it without smoothing. Nil for a text that is too long for a code.
    static func of(_ code: String) -> CGImage? {
        if let known = drawn[code] { return known }
        guard let picture = once(code) else { return nil }
        if drawn.count > 8 { drawn.removeAll() }
        drawn[code] = picture
        return picture
    }

    /// For a code that is a secret. Nothing keeps it after the page.
    static func once(_ code: String) -> CGImage? {
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(code.utf8)
        filter.correctionLevel = "M"
        return filter.outputImage.flatMap { artist.createCGImage($0, from: $0.extent) }
    }
}

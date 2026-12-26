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
        let filter = CIFilter.qrCodeGenerator()
        filter.message = Data(code.utf8)
        filter.correctionLevel = "M"
        guard let squares = filter.outputImage, let picture = artist.createCGImage(squares, from: squares.extent) else { return nil }
        if drawn.count > 8 { drawn.removeAll() }
        drawn[code] = picture
        return picture
    }
}

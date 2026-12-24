import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

/// The picture at the top of an invoice, redrawn as a small PNG so no photo details travel with it.
/// The service accepts at most 256 by 256 pixels.
struct InvoiceLogo: Equatable, @unchecked Sendable {
    static let side = 256
    static let maxBytes = 290_000
    let png: Data
    let image: CGImage

    init?(_ source: Data) {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: Self.side,
        ]
        guard let file = CGImageSourceCreateWithData(source as CFData, nil),
              let small = CGImageSourceCreateThumbnailAtIndex(file, 0, options as CFDictionary),
              small.width <= Self.side, small.height <= Self.side else { return nil }
        let output = NSMutableData()
        guard let writer = CGImageDestinationCreateWithData(output, UTType.png.identifier as CFString, 1, nil) else { return nil }
        CGImageDestinationAddImage(writer, small, nil)
        guard CGImageDestinationFinalize(writer), output.length <= Self.maxBytes else { return nil }
        png = output as Data
        image = small
    }

    var dataURL: String { "data:image/png;base64," + png.base64EncodedString() }
    static func == (left: Self, right: Self) -> Bool { left.png == right.png }
}

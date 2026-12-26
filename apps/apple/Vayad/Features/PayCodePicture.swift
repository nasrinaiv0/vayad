import CoreImage
import ImageIO
import SwiftUI
import Vision

/// Finds the payment code in a picture, on this device. The picture is never sent and never kept.
enum PayCodePicture {
    private static let most = 25 * 1024 * 1024

    static func read(_ data: Data) async throws -> String {
        guard data.count <= most else { throw APIError.validation(String(localized: "This picture is too large. Use one up to 25 MB.")) }
        let found = await Task.detached(priority: .userInitiated) { page(data).map(texts) }.value
        guard let found else { throw APIError.validation(String(localized: "This picture can't be opened. Try a photo or a screenshot.")) }
        guard let first = found.first else {
            throw APIError.validation(String(localized: "No QR code found in this picture. Try a closer, sharper one."))
        }
        guard let code = found.lazy.compactMap({ PayCode.accepted(PayCode.written($0)) }).first else { throw APIError.validation(PayCode.whyNot(first)) }
        return code
    }

    /// The picture the right way up, on white paper with an edge, which a code cropped to its border needs.
    private static func page(_ data: Data) -> CGImage? {
        let options: [CFString: Any] = [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
                                        kCGImageSourceThumbnailMaxPixelSize: 2400]
        guard let source = CGImageSourceCreateWithData(data as CFData, nil),
              let picture = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { return nil }
        let edge = max(picture.width, picture.height) / 16 + 4, width = picture.width + 2 * edge, height = picture.height + 2 * edge
        guard let paper = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                    space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { return nil }
        paper.setFillColor(red: 1, green: 1, blue: 1, alpha: 1)
        paper.fill(CGRect(x: 0, y: 0, width: width, height: height))
        paper.draw(picture, in: CGRect(x: edge, y: edge, width: picture.width, height: picture.height))
        return paper.makeImage()
    }

    private static func texts(in page: CGImage) -> [String] {
        let request = VNDetectBarcodesRequest()
        request.symbologies = [.qr]
        try? VNImageRequestHandler(cgImage: page).perform([request])
        let found = (request.results ?? []).compactMap(\.payloadStringValue)
        guard found.isEmpty else { return found }
        // Apple's older reader, for what Vision misses and for simulators, where Vision may not run.
        let reader = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])
        return (reader?.features(in: CIImage(cgImage: page)) ?? []).compactMap { ($0 as? CIQRCodeFeature)?.messageString }
    }
}

#if os(iOS)
import AVFoundation

/// Apple's camera for one photo. The photo isn't added to the library.
struct CameraPhoto: UIViewControllerRepresentable {
    /// The photo, or nil when the person changed their mind.
    let onPhoto: (Data?) -> Void

    /// There is a camera, and the app says why it needs one. Apple ends an app that doesn't.
    static var isThere: Bool {
        UIImagePickerController.isSourceTypeAvailable(.camera) && Bundle.main.object(forInfoDictionaryKey: "NSCameraUsageDescription") != nil
    }
    /// The person or their organisation switched it off.
    static var isBlocked: Bool { [.denied, .restricted].contains(AVCaptureDevice.authorizationStatus(for: .video)) }

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let camera = UIImagePickerController()
        camera.sourceType = .camera
        camera.delegate = context.coordinator
        return camera
    }

    func updateUIViewController(_ camera: UIImagePickerController, context: Context) {}

    func makeCoordinator() -> Coordinator { Coordinator(onPhoto) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        private let onPhoto: (Data?) -> Void

        init(_ onPhoto: @escaping (Data?) -> Void) { self.onPhoto = onPhoto }

        func imagePickerController(_ camera: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            onPhoto((info[.originalImage] as? UIImage)?.jpegData(compressionQuality: 0.9))
        }

        func imagePickerControllerDidCancel(_ camera: UIImagePickerController) { onPhoto(nil) }
    }
}
#endif

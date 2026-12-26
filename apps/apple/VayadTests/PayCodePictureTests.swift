#if os(iOS)
import SwiftUI
import XCTest
@testable import Vayad

/// Reads codes from pictures made here. Nothing is requested.
@MainActor final class PayCodePictureTests: XCTestCase {
    /// A code drawn to the edge of the picture, on no paper at all.
    private func picture(of code: String) throws -> Data {
        let squares = UIImage(cgImage: try XCTUnwrap(QRPicture.of(code)))
        return UIGraphicsImageRenderer(size: CGSize(width: 420, height: 420)).pngData { page in
            page.cgContext.interpolationQuality = .none
            squares.draw(in: CGRect(x: 0, y: 0, width: 420, height: 420))
        }
    }

    private func refusal(_ data: Data) async -> String {
        do { return try await "Read " + PayCodePicture.read(data) } catch { return error.localizedDescription }
    }

    func testAPaymentCodeIsReadFromAPicture() async throws {
        let link = try await PayCodePicture.read(picture(of: "HTTPS://pay.example.com/luna"))
        XCTAssertEqual(link, "https://pay.example.com/luna")
        let merchant = try XCTUnwrap(InvoiceCases.shared().pay_codes.first { $0.ok && $0.code.hasPrefix("000201") }).code
        let read = try await PayCodePicture.read(picture(of: merchant))
        XCTAssertEqual(read, merchant)
    }

    func testOtherPicturesSayWhatToDo() async throws {
        let unsafe = await refusal(try picture(of: "http://pay.example.com/luna"))
        XCTAssertEqual(unsafe, "This code opens a link that isn't secure. Use one that starts with https://")
        let blank = UIGraphicsImageRenderer(size: CGSize(width: 200, height: 200)).pngData { page in
            UIColor.white.setFill()
            page.fill(CGRect(x: 0, y: 0, width: 200, height: 200))
        }
        let empty = await refusal(blank)
        XCTAssertEqual(empty, "No QR code found in this picture. Try a closer, sharper one.")
        let broken = await refusal(Data("not a picture".utf8))
        XCTAssertEqual(broken, "This picture can't be opened. Try a photo or a screenshot.")
        let large = await refusal(Data(count: 26 * 1024 * 1024))
        XCTAssertEqual(large, "This picture is too large. Use one up to 25 MB.")
    }
}
#endif

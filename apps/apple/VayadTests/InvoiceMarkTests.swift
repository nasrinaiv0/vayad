import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import Vayad

@MainActor final class InvoiceMarkTests: XCTestCase {
    private func picture(width: Int, height: Int) throws -> Data {
        let context = try XCTUnwrap(CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                                              space: CGColorSpaceCreateDeviceRGB(),
                                              bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(red: 0.2, green: 0.4, blue: 0.6, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let data = NSMutableData()
        let writer = try XCTUnwrap(CGImageDestinationCreateWithData(data, UTType.jpeg.identifier as CFString, 1, nil))
        CGImageDestinationAddImage(writer, try XCTUnwrap(context.makeImage()), nil)
        XCTAssertTrue(CGImageDestinationFinalize(writer))
        return data as Data
    }

    private func newDraft() -> DraftStore {
        DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300),
                                user: .init(id: UUID(), email: nil, factors: nil)))
    }

    func testAPictureBecomesASmallPNG() throws {
        let logo = try XCTUnwrap(InvoiceLogo(picture(width: 1200, height: 600)))
        XCTAssertEqual(logo.image.width, 256)
        XCTAssertEqual(logo.image.height, 128)
        XCTAssertTrue(logo.png.starts(with: [0x89, 0x50, 0x4E, 0x47]))
        XCTAssertTrue(logo.dataURL.hasPrefix("data:image/png;base64,"))
        XCTAssertNil(InvoiceLogo(Data("not a picture".utf8)))
    }

    func testAnInvoiceNeedsALogoOrAName() throws {
        let draft = newDraft()
        defer { draft.cancel() }
        XCTAssertFalse(draft.hasMark)
        draft.senderName = "  "
        XCTAssertFalse(draft.hasMark)
        draft.senderName = "River Lane"
        XCTAssertTrue(draft.hasMark)
        draft.senderName = ""
        let permit = draft.exportPermit
        draft.logo = try InvoiceLogo(picture(width: 40, height: 40))
        XCTAssertTrue(draft.hasMark)
        XCTAssertFalse(permit.isValid, "A new logo must stop an export of the old invoice")
        let sent = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(DownloadContent(draft: draft))) as? [String: Any])
        XCTAssertNil(sent["sender"])
        let presentation = try XCTUnwrap(sent["presentation"] as? [String: Any])
        XCTAssertEqual(presentation["logo_png"] as? String, draft.logo?.dataURL)
    }
}

import XCTest
@testable import Vayad

final class DesignTests: XCTestCase {
    private func design(_ name: String = "imperial") throws -> TemplateSpec { try XCTUnwrap(PremiumCollection.byKey()[name]) }

    func testTheArtworkOfEveryDesignIsThere() throws {
        let art = try XCTUnwrap(PremiumArt.bundled, "Add contracts/templates/premium-art.json to the app")
        XCTAssertEqual([art.width, art.height], [210, 297])
        XCTAssertEqual(art.band, SVGPath.steps("M0 0H210V52H0Z"))
        for header in TemplateSpec.Header.allCases {
            for ornament in TemplateSpec.Ornament.allCases {
                var spec = try design()
                (spec.header, spec.ornament) = (header, ornament)
                XCTAssertEqual(art.corner(spec) == nil, header == .none)
                for layer in art.top(spec) + art.bottom(spec) { XCTAssertGreaterThan(layer.path.count, 1) }
                XCTAssertEqual(art.top(spec).isEmpty, ornament == .none)
            }
        }
    }

    func testPathsReadTheWaySVGWritesThem() {
        let at = { (x: Double, y: Double) in CGPoint(x: x, y: y) }
        XCTAssertEqual(SVGPath.steps("M1 2 3 4h2v-1l1-1z"), [.move(at(1, 2)), .line(at(3, 4)), .line(at(5, 4)), .line(at(5, 3)), .line(at(6, 2)), .close])
        XCTAssertEqual(SVGPath.steps("m.5.5l1,1zm1 0"), [.move(at(0.5, 0.5)), .line(at(1.5, 1.5)), .close, .move(at(1.5, 0.5))])
        XCTAssertEqual(SVGPath.steps("M0 0C0 1 1 2 2 2S4 3 4 4"), [.move(at(0, 0)), .curve(at(0, 1), at(1, 2), at(2, 2)), .curve(at(3, 2), at(4, 3), at(4, 4))])
        XCTAssertEqual(SVGPath.steps("M0 0Q3 0 3 3T6 6"), [.move(at(0, 0)), .curve(at(2, 0), at(3, 1), at(3, 3)), .curve(at(3, 5), at(4, 6), at(6, 6))])
        XCTAssertEqual(SVGPath.steps("M0 0L1"), [.move(at(0, 0))], "Half a line is not drawn")
        XCTAssertEqual(SVGPath.steps("10 10"), [])
    }

    /// The PDF and the web app read the same picture.
    func testALogoIsReadAsLinesLikeInTheBrowser() throws {
        struct Shared: Decodable { let pixels: [[String]], lines: [[UInt8]] }
        let url = try XCTUnwrap(Bundle(for: DesignTests.self).url(forResource: "logo-lines", withExtension: "json"))
        let shared = try JSONDecoder().decode(Shared.self, from: Data(contentsOf: url))
        let bytes = try shared.pixels.flatMap { try $0.flatMap { hex -> [UInt8] in
            let value = try XCTUnwrap(UInt32(hex.dropFirst(), radix: 16))
            return [UInt8(value >> 16 & 255), UInt8(value >> 8 & 255), UInt8(value & 255), 255]
        } }
        XCTAssertEqual(LogoLines.edges(bytes, width: shared.pixels[0].count, height: shared.pixels.count), shared.lines.flatMap { $0 })
        XCTAssertEqual(LogoLines.edges([], width: 9, height: 9), [], "A picture that can't be read has no lines")
    }

    func testAnArcStaysOnItsCircle() {
        // Half a circle around 10, 0, with the flags written together.
        for (text, side) in [("M0 0A10 10 0 0120 0", -1.0), ("M0 0a10 10 0 1 0 20 0", 1.0)] {
            let steps = SVGPath.steps(text)
            XCTAssertEqual(steps.count, 3, text)
            var ends: [CGPoint] = []
            for case .curve(_, _, let end) in steps { ends.append(end) }
            XCTAssertEqual(ends.last, CGPoint(x: 20, y: 0))
            XCTAssertEqual(ends[0].x, 10, accuracy: 1e-9)
            XCTAssertEqual(ends[0].y, 10 * side, accuracy: 1e-9)
        }
        // A radius that is too small grows until it reaches.
        XCTAssertEqual(SVGPath.steps("M0 0A1 1 0 0 1 20 0").count, 3)
        XCTAssertEqual(SVGPath.steps("M0 0A0 5 0 0 1 20 0"), [.move(.zero), .line(CGPoint(x: 20, y: 0))])
    }

    /// The same answers as `handPalette` in the web app.
    func testColoursPickedByHandStayReadable() throws {
        let palette = try design().palette
        let cases: [(String, String, [String], Bool)] = [
            ("#0F1F3D", "#B8893B", ["#0F1F3D", "#35435C", "#B8893B", "#DCC49D"], false),
            ("#808080", "#808080", ["#717171", "#888888", "#858585", "#C2C2C2"], true),
            ("#FF0000", "#ff0000", ["#D60000", "#DD2929", "#FF1414", "#FF8A8A"], true),
            ("#FFE600", "#101010", ["#FFE600", "#FFEA29", "#101010", "#888888"], false),
        ]
        for (main, line, expected, adjusted) in cases {
            let picked = palette.picked(main: main, line: line)
            XCTAssertEqual([picked.palette.primary, picked.palette.secondary, picked.palette.metal, picked.palette.metalLight], expected)
            XCTAssertEqual(picked.adjusted, adjusted)
            XCTAssertEqual([picked.palette.ink, picked.palette.paper], [palette.ink, palette.paper])
        }
        for pair in TemplateSpec.pairs { XCTAssertFalse(palette.picked(main: pair.main, line: pair.line).adjusted, pair.name) }
    }

    func testAChangedDesignHasItsOwnNameAndPlace() throws {
        let all = try PremiumCollection.bundled(), standard = DesignChoice.all(mine: [nil], collection: all)
        XCTAssertEqual(standard.map(\.name).prefix(2), ["Standard", all[0].name])
        XCTAssertEqual(standard.count, all.count + 1)
        var mine = all[1]
        mine.closing = .partnership
        mine.name = mine.ownName
        XCTAssertEqual(mine.name, "My " + all[1].name)
        XCTAssertEqual(mine.ownName, mine.name)
        var other = mine
        other.closing = .trust
        let choices = DesignChoice.all(mine: [mine, other, mine, all[0]], collection: all)
        XCTAssertEqual(choices.map(\.isOwn), [true, true] + Array(repeating: false, count: all.count + 1))
        XCTAssertEqual(choices.place(of: other), 1)
        XCTAssertEqual(choices.place(of: nil), 2)
        XCTAssertEqual(Set(choices.map(\.id)).count, choices.count)
        mine.name = String(repeating: "a", count: 32)
        XCTAssertEqual(mine.ownName.count, 32)
    }

    func testTheBackdropIsLeftOutWhenItIsFull() throws {
        var spec = try design()
        XCTAssertEqual(spec.strength, 1)
        XCTAssertFalse(String(decoding: try JSONEncoder().encode(spec), as: UTF8.self).contains("backdrop"))
        spec.backdrop = .soft
        XCTAssertEqual(spec.strength, 0.5)
        spec.backdrop = TemplateSpec.Backdrop.none
        XCTAssertEqual(spec.strength, 0)
        XCTAssertTrue(String(decoding: try JSONEncoder().encode(spec), as: UTF8.self).contains(#""backdrop":"none""#))
    }

    func testATitleStandsOnThePageAsInThePDF() throws {
        for one in try InvoiceCases.shared().titles {
            let printed = InvoiceWords.lines(one.title)
            XCTAssertEqual(printed.lines, one.lines)
            XCTAssertEqual(printed.size, one.size, accuracy: 0.005, one.title)
        }
        XCTAssertEqual(InvoiceWords.file(number: "  "), "invoice")
        XCTAssertEqual(InvoiceWords.file(number: "№ 7/2026."), "invoice-7-2026")
        XCTAssertEqual(["Net 30 days", "Due on receipt", ""].map(InvoiceWords.pay),
                       ["Payment is due net 30 days from the invoice date.", "Payment is due on receipt.", "Thank you."])
    }

    func testAPageShowsAmountsAsText() {
        XCTAssertEqual(Printed.amount("12096.5", currency: "PHP"), "12,096.50")
        XCTAssertEqual(Printed.amount("-1000000", currency: "JPY"), "-1,000,000")
        XCTAssertEqual(Printed.amount("0.1234", currency: "PHP"), "0.1234")
        XCTAssertEqual(Printed.amount("—", currency: "PHP"), "—")
        XCTAssertEqual(Printed.day("2027-01-09"), "Jan 9, 2027")
    }
}

@MainActor final class DesignForNewInvoicesTests: XCTestCase {
    private func store(_ profile: String) -> DraftStore {
        let draft = DraftStore(grant: .init(access_token: "test", expiresAt: Date().addingTimeInterval(300), user: .init(id: UUID(), email: nil, factors: nil)),
                               service: ServiceStub.service { seen in
            seen.request.httpMethod == "GET" ? .init(body: #"[{"profile":\#(profile)}]"#) : .init(status: 201, body: "")
        })
        addTeardownBlock { @MainActor in draft.cancel() }
        return draft
    }

    func testOnlyPremiumChangesTheDesignAndEverythingElseInTheProfileStays() async throws {
        let draft = store(#"{"use":"business","name":"NasrinAI Software Development","later":"kept"}"#)
        let design = try XCTUnwrap(PremiumCollection.bundled().first)
        do {
            try await draft.useForNewInvoices(design)
            XCTFail("Free changed the design")
        } catch { XCTAssertEqual(error.localizedDescription, "This design unlocks with Premium.") }
        XCTAssertTrue(ServiceStub.requests.isEmpty)

        draft.premium = true
        try await draft.useForNewInvoices(design)
        let sent = try XCTUnwrap(ServiceStub.requests.last?.json?["profile"] as? [String: Any])
        XCTAssertEqual(sent["later"] as? String, "kept")
        XCTAssertEqual((sent["design"] as? [String: Any])?["name"] as? String, design.name)
        XCTAssertEqual(draft.fields.look.design, design, "An invoice nobody has changed starts with it at once")
        XCTAssertEqual(draft.paper.seller, "NasrinAI Software Development")
    }

    func testAFirstChangeNamesTheBusinessAsTheDeviceDoes() async throws {
        let draft = store(#"{"use":"personal","name":"","logo":""}"#)
        XCTAssertFalse(draft.hasBusinessName)
        draft.senderName = "Dirk"
        XCTAssertTrue(draft.hasBusinessName)
        let wallet = PaymentMethod(name: "GCash", details: "Dirk")
        try await draft.changeBusiness { $0.paymentMethods = [wallet] }
        let sent = try XCTUnwrap(ServiceStub.requests.last?.json?["profile"] as? [String: Any])
        XCTAssertEqual(sent["name"] as? String, "Dirk")
        XCTAssertEqual(sent["use"] as? String, "personal")
        XCTAssertEqual(draft.profile.profile?.paymentMethods, [wallet])
    }

    func testAPageForChoosingShowsTheInvoiceBeingWritten() {
        let draft = store("{}")
        draft.currency = "PHP"
        draft.clientName = "Dirk"
        draft.lines = [DraftLine(description: "Booking website", quantity: "2", unit: "page", unitPrice: "1500")]
        let page = draft.paper
        XCTAssertEqual(page.client, "Dirk")
        XCTAssertEqual(page.lines, [.init(name: "Booking website", detail: "per page", quantity: "2", price: "1,500.00", amount: "—")])
        XCTAssertEqual(page.total, "—", "The app never works out a total itself")
        XCTAssertFalse(page.isSample)
        XCTAssertTrue(PaperContent.sample(seller: "").isSample)
    }
}

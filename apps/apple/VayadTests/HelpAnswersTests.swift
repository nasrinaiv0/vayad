import Foundation
import XCTest
@testable import Vayad

final class HelpAnswersTests: XCTestCase {
    func testEveryAnswerHasItsPlaceInTheHelpCenter() throws {
        let pages = try XCTUnwrap(ReaderPage.bundled)
        let everything = HelpLibrary.find("")
        XCTAssertEqual(everything.map(\.title), HelpLibrary.topics)
        XCTAssertEqual(everything.reduce(0) { $0 + $1.answers.count }, pages["support"]?.sections.count)
        XCTAssertEqual(Set(HelpLibrary.answers.map(\.id)).count, HelpLibrary.answers.count)
        XCTAssertEqual(everything.first?.answers.first?.heading, "Where do I start?")
    }

    func testTheDocumentsNameNoOtherPlatform() throws {
        let pages = try XCTUnwrap(ReaderPage.bundled)
        let texts = pages.values.flatMap(\.sections).map(\.body) + HelpLibrary.answers.map(\.body)
        XCTAssertFalse(texts.contains { $0.contains("Android") })
        XCTAssertTrue(texts.contains { $0.hasPrefix("With Premium, open Automation on the web or in this app.") })
    }

    func testASearchNeedsEveryWordInAnyOrder() {
        let answers = [HelpAnswer(topic: "Payments", heading: "How do I add a QR code?", body: "It doesn’t collect money."),
                       HelpAnswer(topic: "Start", heading: "Who can sign in?", body: "Anyone. Café owners too.")]
        func found(_ question: String) -> [String] { HelpLibrary.find(question, in: answers).flatMap(\.answers).map(\.topic) }
        XCTAssertEqual(found("  "), ["Start", "Payments"], "The order of the topics, not of the file")
        XCTAssertEqual(found("code QR"), ["Payments"])
        XCTAssertEqual(found("doesnt"), ["Payments"])
        XCTAssertEqual(found("CAFE"), ["Start"])
        XCTAssertEqual(found("code cafe"), [])
        XCTAssertEqual(found("payments money"), ["Payments"], "The topic counts too")
        XCTAssertEqual(found("?!"), ["Start", "Payments"])
    }

    func testTheDateComesFromTheVersion() {
        XCTAssertEqual(ReadingText.updated("2026-12-26.2", locale: Locale(identifier: "en_GB")), "Updated 26 December 2026")
        XCTAssertNil(ReadingText.updated("soon"))
        for (name, page) in ReaderPage.bundled ?? [:] where name != "support" {
            XCTAssertNotNil(page.version.flatMap { ReadingText.updated($0) }, name)
        }
    }

    func testTheFirstWordsBecomeALabel() {
        XCTAssertEqual(ReadingText.paragraphs("Brazil: you can ask.\n\nWrite to us. Then: wait."),
                       [.init(label: "Brazil:", text: " you can ask."), .init(label: "", text: "Write to us. Then: wait.")])
        XCTAssertEqual(ReadingText.paragraphs("https://vayad.example is ours").first?.label, "")
    }

    func testOnlyTheTwoMailboxesBecomeLinks() {
        let text = ReadingText.linked("Email support@nasrinai.com or dpo@nasrinai.com, support@nasrinai.com. Not dirk@nasrinai.example.")
        XCTAssertEqual(String(text.characters), "Email support@nasrinai.com or dpo@nasrinai.com, support@nasrinai.com. Not dirk@nasrinai.example.")
        XCTAssertEqual(text.runs.compactMap { $0.link?.absoluteString }, ["mailto:support@nasrinai.com", "mailto:dpo@nasrinai.com", "mailto:support@nasrinai.com"])
    }
}

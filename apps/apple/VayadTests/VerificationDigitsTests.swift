import XCTest
@testable import Vayad

final class VerificationDigitsTests: XCTestCase {
    func testTypingDeletingAndAutofillUseTheSameSingleSubmission() {
        var input = VerificationDigits()
        for edit in ["0", "01", "0", "", "012", "01234"] {
            XCTAssertNil(input.edit(edit))
            XCTAssertEqual(input.digits, edit)
            XCTAssertFalse(input.verifying)
        }
        XCTAssertEqual(input.edit("012345"), "012345")
        XCTAssertTrue(input.verifying)
        XCTAssertNil(input.edit("012345"))
        XCTAssertNil(input.paste(["012345"]))
        input.reset()
        XCTAssertTrue(input.digits.isEmpty)
        XCTAssertEqual(input.edit("009911"), "009911")
    }

    func testExplicitPasteReplacesPartialInputAndPreservesZeros() {
        for text in ["012345", " 012 345\n", "012-345", "012\u{202f}345", "０１２３４５", "٠١٢٣٤٥"] {
            var input = VerificationDigits()
            XCTAssertNil(input.edit("88"))
            XCTAssertEqual(input.paste([text]), "012345")
            XCTAssertFalse(input.invalidPaste)
        }
    }

    func testAmbiguousOrLongInputNeverSubmitsAPrefix() {
        for items in [[], ["12345"], ["1234567"], ["123456 654321"], ["12:34 56"], ["A123456"],
                      ["123456", "234567"], ["12 34 567"], ["１２３四五六"], [String(repeating: " ", count: 1000) + "123456"]] {
            var input = VerificationDigits()
            XCTAssertNil(input.edit("09"))
            XCTAssertNil(input.paste(items))
            XCTAssertTrue(input.invalidPaste)
            XCTAssertEqual(input.digits, "09")
            XCTAssertNil(input.edit("1234567"))
            XCTAssertFalse(input.verifying)
            XCTAssertEqual(input.edit("012345"), "012345")
            XCTAssertFalse(input.invalidPaste)
        }
    }

    func testKeyboardPasteWithSpacesAndRetryAfterFailure() {
        var input = VerificationDigits()
        XCTAssertEqual(input.edit("001 122"), "001122")
        input.reset()
        XCTAssertNil(input.edit("123 45"))
        XCTAssertEqual(input.digits, "12345")
        XCTAssertEqual(input.edit("123456"), "123456")
        input.reset()
        XCTAssertFalse(input.verifying)
        XCTAssertFalse(input.invalidPaste)
        XCTAssertEqual(input.digits, "")
    }
}

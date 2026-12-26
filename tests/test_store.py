import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from tools import store_check


def png(width, height, colour=2, extra=b""):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", width, height, 8, colour, 0, 0, 0)) + extra + chunk(b"IEND", b"")


class PictureTests(unittest.TestCase):
    def problem(self, data, **rule):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder, "a.png")
            file.write_bytes(data)
            return store_check.picture_problem(file, store_check.Picture(1320, 2868, **rule))

    def test_the_exact_size_is_accepted(self):
        self.assertIsNone(self.problem(png(1320, 2868)))

    def test_a_wrong_size_or_a_see_through_picture_is_refused(self):
        self.assertIn("1320 × 2868", self.problem(png(1319, 2868)))
        self.assertIn("see-through", self.problem(png(1320, 2868, colour=6)))
        trns = struct.pack(">I", 6) + b"tRNS" + bytes(6) + struct.pack(">I", zlib.crc32(b"tRNS" + bytes(6)))
        self.assertIn("see-through", self.problem(png(1320, 2868, extra=trns)))

    def test_the_icon_needs_four_channels_and_a_small_file(self):
        self.assertIsNone(self.problem(png(1320, 2868, colour=6), alpha=True, limit=1000))
        self.assertIn("32-bit", self.problem(png(1320, 2868), alpha=True))
        self.assertIn("larger", self.problem(png(1320, 2868), limit=10))

    def test_a_file_that_is_not_a_png_is_refused(self):
        self.assertIn("PNG", self.problem(b"GIF89a" + bytes(40)))


class WordTests(unittest.TestCase):
    def test_length_is_counted_in_letters_and_empty_text_is_refused(self):
        self.assertEqual(store_check.word_problems("app-store/subtitle", "₱" * 30), [])
        self.assertIn("31", store_check.word_problems("app-store/subtitle", "₱" * 31)[0])
        self.assertEqual(len(store_check.word_problems("app-store/subtitle", " ")), 1)

    def test_claims_prices_and_the_other_store_are_refused(self):
        for text in ("The best invoices", "Vayad is #1", "Only ₱99", "$5 a month", "50% off", "Also on Android"):
            self.assertEqual(len(store_check.word_problems("app-store/description", text)), 1, text)
        self.assertEqual(len(store_check.word_problems("google-play/full-description", "Also on iPhone")), 1)
        self.assertEqual(store_check.word_problems("google-play/full-description", "Works on Android, at 1,500 an hour"), [])

    def test_keywords_do_not_waste_room(self):
        self.assertEqual(store_check.word_problems("app-store/keywords", "quote,small business,pdf"), [])
        self.assertEqual(len(store_check.word_problems("app-store/keywords", "quote, pdf")), 1)
        self.assertEqual(len(store_check.word_problems("app-store/keywords", "quote,quote")), 1)


class ListingTests(unittest.TestCase):
    def test_everything_in_the_store_folder_can_be_uploaded(self):
        self.assertEqual(store_check.problems(), [])


if __name__ == "__main__":
    unittest.main()

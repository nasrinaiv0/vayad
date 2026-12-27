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

    def test_an_invoice_is_never_called_a_draft_or_an_estimate(self):
        for text in ("Draft an invoice", "Invoices & Estimates", "Keep saved drafts in one place", "Send quotations"):
            self.assertEqual(len(store_check.word_problems("app-store/description", text)), 1, text)
        self.assertEqual(store_check.word_problems("app-store/description", "Make an invoice and send it"), [])

    def test_the_listing_cannot_advertise_a_plan_that_cannot_be_bought(self):
        for record in ("Vayad Premium", "Chat with Aries", "PREMIUM"):
            self.assertTrue(store_check.word_problems("app-store/description", record))
            self.assertTrue(store_check.word_problems("google-play/full-description", record))

    def test_what_is_new_is_short_enough_for_google(self):
        self.assertEqual(store_check.word_problems("google-play/whats-new", "a" * 500), [])
        self.assertIn("500", store_check.word_problems("google-play/whats-new", "a" * 501)[0])

    def test_keywords_do_not_waste_room(self):
        self.assertEqual(store_check.word_problems("app-store/keywords", "bill,small business,pdf"), [])
        self.assertEqual(len(store_check.word_problems("app-store/keywords", "bill, pdf")), 1)
        self.assertEqual(len(store_check.word_problems("app-store/keywords", "bill,bill")), 1)


class ListingTests(unittest.TestCase):
    def test_every_text_is_checked(self):
        files = {f"{path.parent.name}/{path.stem}" for path in (store_check.STORE / "listing").rglob("*.txt")}
        self.assertEqual(files, set(store_check.LENGTHS))

    def test_everything_in_the_store_folder_can_be_uploaded(self):
        self.assertEqual(store_check.problems(), [])

    def test_only_the_premium_widget_is_called_premium(self):
        panel = next(line for line in (store_check.STORE / "art/screens.ts").read_text().splitlines() if "'widget-settings'" in line)
        self.assertIn("note: 'Owed to you: with Vayad Premium'", panel)

    def test_replacing_an_approved_picture_requires_another_review(self):
        with tempfile.TemporaryDirectory() as folder:
            store = Path(folder)
            image = store / "app-store/ipad/1-invoice.png"
            image.parent.mkdir(parents=True)
            image.write_bytes(png(2064, 2752))
            (store / store_check.LOOKED_AT).write_text(store_check.sources(store) + "\n")
            self.assertEqual(store_check.old_pictures(store), [])
            image.write_bytes(png(2064, 2752, extra=b"different"))
            self.assertTrue(store_check.old_pictures(store))

    def test_pictures_older_than_their_captions_are_refused(self):
        with tempfile.TemporaryDirectory() as folder:
            store = Path(folder)
            (store / "art").mkdir()
            caption = store / "art/screens.ts"
            caption.write_text("See who owes you.")
            self.assertEqual(len(store_check.old_pictures(store)), 1)
            (store / store_check.LOOKED_AT).write_text(store_check.sources(store) + "\n")
            self.assertEqual(store_check.old_pictures(store), [])
            caption.write_text("Know what is due.")
            self.assertEqual(len(store_check.old_pictures(store)), 1)
        for pattern in store_check.SOURCES:
            self.assertTrue(list(store_check.STORE.glob(pattern)), pattern)


if __name__ == "__main__":
    unittest.main()

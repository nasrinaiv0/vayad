import re
import struct
import tempfile
import unittest
import zlib
from pathlib import Path

from tools import store_check


def png(width, height, colour=2, extra=b"", compressed=None):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, colour, 0, 0, 0)
    if compressed is None:
        compressed = zlib.compress(bytes((width * (4 if colour == 6 else 3) + 1) * height))
    return store_check.SIGNATURE + chunk(b"IHDR", header) + extra + chunk(b"IDAT", compressed) + chunk(b"IEND", b"")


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
        self.assertIsNone(self.problem(png(1320, 2868, colour=6), alpha=True, limit=16_000))
        self.assertIn("32-bit", self.problem(png(1320, 2868), alpha=True))
        self.assertIn("larger", self.problem(png(1320, 2868), limit=10))

    def test_an_interrupted_download_is_rejected_without_aborting_the_gallery_check(self):
        image = png(1320, 2868)
        for data in [image[:16], image[:24], image[:-1], image[:-12], image + b"trailing"]:
            with self.subTest(length=len(data)):
                self.assertIn("PNG", self.problem(data) or "")

    def test_png_needs_real_intact_pixel_rows(self):
        with tempfile.TemporaryDirectory() as folder:
            file = Path(folder, "a.png")
            rule = store_check.Picture(2, 1)
            good = png(2, 1)
            bad = bytearray(good)
            bad[30] ^= 1
            for name, data in [
                ("missing pixels", good[:33] + good[-12:]),
                ("bad checksum", bytes(bad)),
                ("broken stream", png(2, 1, compressed=b"wrong")),
                ("short row", png(2, 1, compressed=zlib.compress(bytes(6)))),
                ("long row", png(2, 1, compressed=zlib.compress(bytes(64_000)))),
                ("bad filter", png(2, 1, compressed=zlib.compress(bytes([5]) + bytes(6)))),
            ]:
                with self.subTest(name=name):
                    file.write_bytes(data)
                    self.assertIn("PNG", store_check.picture_problem(file, rule) or "")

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
        listing = store_check.STORE / "listing"
        files = {str(path.relative_to(listing).with_suffix("")) for path in listing.rglob("*.txt")
                 if not path.relative_to(listing).match("app-store/*/description.txt")}
        self.assertEqual(files, set(store_check.LENGTHS))

    def test_everything_in_the_store_folder_can_be_uploaded(self):
        self.assertEqual(store_check.problems(), [])

    def test_the_pictures_claim_only_what_every_account_gets(self):
        panels = (store_check.STORE / "art/screens.ts").read_text()
        for promise in (store_check.UNAVAILABLE, store_check.OLD_WORDS, re.compile(r"automatic|sends? (it|them)|\bnote:", re.IGNORECASE)):
            self.assertIsNone(promise.search(panels), promise.pattern)

    def test_the_texts_claim_only_what_every_account_gets(self):
        listing = store_check.STORE / "listing"
        texts = {f"{path.parent.name}/{path.stem}": path.read_text(encoding="utf-8") for path in listing.rglob("*.txt")}
        # QR codes, more designs and sharing from the app come with a subscription.
        paid = re.compile(r"\bqr\b|template|design|\bshare", re.IGNORECASE)
        for field, text in texts.items():
            self.assertIsNone(paid.search(text), field)
            # The web and Android apps print a logo only for an account with a subscription.
            if field.startswith("google-play/"):
                self.assertNotRegex(text.lower(), r"\blogo\b", field)
        # An account without a subscription downloads the PDF. The person sends it, not the app.
        for field in ("app-store/name", "app-store/subtitle", "google-play/title", "google-play/short-description"):
            self.assertNotRegex(texts[field].lower(), r"\bsend", field)

    def test_every_panel_is_a_capture_of_the_free_account(self):
        panels = (store_check.STORE / "art/screens.ts").read_text()
        apple = re.findall(r"screen: '([\w-]+)'", panels[panels.index("const APPLE"):panels.index("const PLAY")])
        # Google Play shows the same panels, without the page that only the iPhone app has.
        self.assertIn("...APPLE.slice(0, 5), {screen: 'number'", panels)
        play = [screen for screen in apple if screen != "sender"]
        listed = re.search(r"for name in ([\w -]+); do", (store_check.STORE / "apple/capture.sh").read_text())
        self.assertEqual(sorted(apple), sorted(listed[1].split()))
        steps = (store_check.STORE / "android/screens.spec.ts").read_text()
        free = re.findall(r"capture\('([\w-]+)'\)|^\s+\['([\w-]+)', /", steps[steps.index("without a subscription"):], re.MULTILINE)
        self.assertEqual(sorted(play), sorted(first or second for first, second in free))

    def test_apple_premium_export_uses_the_grid_instead_of_the_standard_carousel(self):
        camera = (store_check.STORE / "apple/StoreScreensTests.swift").read_text()
        grid = camera.split('photograph("designs",', 1)[1].split('photograph("automation"', 1)[0]
        self.assertIn("DesignGrid(", grid)
        self.assertIn("premium: account.premium", grid)
        self.assertNotIn("select(tab:", grid)
        self.assertIn("XCTAssertEqual(choices.count, 9", camera)
        self.assertIn("DesignChoice.all(mine: [], collection: draft.designs)", camera)

    def test_the_folding_paper_is_the_invoice_on_the_screens(self):
        paper = (store_check.STORE / "art/paper.ts").read_text()
        steps = (store_check.STORE / "android/screens.spec.ts").read_text()
        for shown in ("INV-0104", "₱10,000.00"):
            self.assertIn(shown, steps)
            self.assertIn(shown, paper)
        self.assertRegex(paper, r"Total due</text>\s*<text[^>]*>₱10,000\.00<")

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

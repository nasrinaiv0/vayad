"""Keep the reviewed Free listing separate from the proposed subscription copy."""
import json
import shutil
import tempfile
import unittest
from pathlib import Path

from tools import store_check


class PaidListingTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.source = Path(folder.name) / "paid-review"
        shutil.copytree(store_check.STORE / "paid-review", self.source)

    def test_candidates_pass_only_the_separate_paid_check(self):
        self.assertEqual(store_check.paid_review(self.source), [])
        for field in ("app-store/description", "google-play/full-description"):
            text = (self.source / (field + ".txt")).read_text()
            self.assertTrue(store_check.word_problems(field, text))

    def test_terms_subscription_and_store_management_are_required(self):
        for field, terms in (
            ("app-store/description", [store_check.APPLE_EULA, "Apple", "annual"]),
            ("google-play/full-description", ["Google Play", "monthly", "cancel"]),
        ):
            path = self.source / f"{field}.txt"
            original = path.read_text()
            for term in terms:
                with self.subTest(field=field, term=term):
                    path.write_text(original.replace(term, ""))
                    self.assertTrue(store_check.paid_review(self.source))
            for addition in (" $4.99", " best", " iPhone and Android"):
                path.write_text(original + addition)
                self.assertTrue(store_check.paid_review(self.source))
            path.write_text(original)

    def test_product_names_benefits_and_descriptions_must_fit(self):
        path = self.source / "products.json"
        for platform, field, value in [
            ("app-store", "monthly", {"name": "A" * 31, "description": "PDF"}),
            ("app-store", "annual", {"name": "Annual", "description": "x" * 46}),
            ("google-play", "name", "X" * 56),
            ("google-play", "benefits", ["x" * 41]),
            ("google-play", "benefits", list("abcde")),
            ("google-play", "benefits", ["Free trial"]),
            ("google-play", "benefits", ["$9 a year"]),
        ]:
            data = json.loads((store_check.STORE / "paid-review/products.json").read_text())
            data[platform][field] = value
            path.write_text(json.dumps(data))
            with self.subTest(platform=platform, field=field, value=value):
                self.assertTrue(store_check.paid_review(self.source))

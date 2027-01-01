"""Apple store photos must come from the simulator display holding the window."""
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from store.apple import camera, device
from tests.test_store import png


class AppleCamera(unittest.TestCase):
    def test_duo_may_have_a_separate_runtime(self):
        standard = {"identifier": "stock", "version": "27.2", "isAvailable": True,
                    "supportedDeviceTypes": [{"name": "iPhone 17 Pro Max", "identifier": "phone"}]}
        duo = {**standard, "identifier": "duoOS", "supportedDeviceTypes": [{"name": "iPhone Duo", "identifier": "duo"}]}
        self.assertEqual(device.choose([standard, duo], "^iPhone Duo$", "27.2"), ("duo", "duoOS"))
        with self.assertRaises(SystemExit):
            device.choose([standard, {**duo, "isAvailable": False}], "^iPhone Duo$", "27.2")

    def test_only_duo_uses_display_ids(self):
        for family, size, expected in [
            ("iPhone", "1320 2868", []), ("iPad", "2064 2752", []),
            ("iPhoneDuo", "1398 2034", ["--display=1"]), ("iPhoneDuo", "2007 2853", ["--display=3"]),
        ]:
            with self.subTest(family=family, size=size):
                self.assertEqual(camera.display(family, size), expected)
        for family, size in [("iPhone", "1398 2034"), ("iPhoneDuo", "0 0"), ("iPad", ""), ("bad", "1320 2868")]:
            with self.subTest(family=family, size=size), self.assertRaises(ValueError):
                camera.display(family, size)

    def test_wrong_display_capture_cannot_acknowledge_the_screen(self):
        with tempfile.TemporaryDirectory() as folder:
            source = Path(folder) / "preview.ready"
            source.write_text("1398 2034")
            with patch.object(camera.subprocess, "run") as run:
                run.side_effect = lambda cmd, **kw: Path(cmd[-1]).write_bytes(png(2007, 2853))
                with self.assertRaisesRegex(ValueError, "display"):
                    camera.capture("iPhoneDuo", "unit-test", source)
                self.assertIn("--display=1", run.call_args.args[0])
                self.assertTrue(run.call_args.kwargs["check"])
                run.side_effect = lambda cmd, **kw: Path(cmd[-1]).write_bytes(png(1398, 2034))
                camera.capture("iPhoneDuo", "unit-test", source)
                self.assertTrue(source.with_suffix(".png").is_file())

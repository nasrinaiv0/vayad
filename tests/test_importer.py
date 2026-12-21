"""Regression tests for the pinned split archive import. No network."""
import hashlib
import importlib.util
import tempfile
import unittest
from pathlib import Path
from struct import unpack

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("branding", ROOT / "tools/prepare-branding.py")
branding = importlib.util.module_from_spec(spec)
spec.loader.exec_module(branding)

class OriginalAssets(unittest.TestCase):
    def test_exact_originals_and_runtime_selection(self):
        entries = branding.read_packages()
        self.assertEqual(len(entries), 122)
        selected = branding.runtime_assets(entries)
        self.assertEqual(len(selected), 44)
        self.assertTrue(all(key.startswith("mascots/aries/") for key in selected))
        favicon = (ROOT / "public/logo/favicon.ico").read_bytes()
        self.assertEqual(unpack("<HHH", favicon[:6]), (0, 1, 3))
        for i, size in enumerate((16, 32, 48)):
            start = 6 + i * 16
            *params, length, offset = unpack("<BBBBHHII", favicon[start:start + 16])
            self.assertEqual(params, [size, size, 0, 0, 1, 32])
            self.assertEqual(favicon[offset:offset + length],
                             (ROOT / f"public/logo/vayad-icon-{size}.png").read_bytes())
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            for name in [branding.ICON, *(p[0] for p in branding.PARTS)]:
                (root / name).write_bytes((ROOT / name).read_bytes())
            (root / "public/logo").mkdir(parents=True)
            (root / "public/logo/favicon.ico").write_bytes(favicon)
            branding.build(root)
            actual = {str(p.relative_to(root / "public")): p.read_bytes()
                      for p in (root / "public").rglob("*") if p.is_file()}
            self.assertEqual(actual, {**selected, "logo/favicon.ico": favicon, "favicon.ico": favicon})
            self.assertFalse(any(".zip" in p or p.endswith((".py", ".html")) for p in actual))

    def test_native_icon_sources_require_original_store_dimensions(self):
        entries = branding.read_packages()
        for name in branding.STORE_ICONS:
            with self.subTest(name=name):
                broken = [(kind, path, data[:16] + bytes(8) + data[24:] if path == name else data)
                          for kind, path, data in entries]
                with self.assertRaisesRegex(ValueError, "Store icon"):
                    branding.runtime_assets(broken)

    def test_missing_part_and_tampering(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / branding.ICON).write_bytes((ROOT / branding.ICON).read_bytes())
            with self.assertRaisesRegex(ValueError, "Missing"):
                branding.original_archives(root)
            part, size, digest = branding.PARTS[0]
            data = bytearray((ROOT / part).read_bytes())
            data[-1] ^= 1
            (root / part).write_bytes(data)
            with self.assertRaisesRegex(ValueError, "hash mismatch"):
                branding.original_archives(root)
            self.assertFalse((root / "public").exists())

    def test_wrong_length_and_symlink(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / branding.ICON).write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError, "size mismatch"):
                branding.original_archives(root)
            (root / branding.ICON).unlink()
            (root / branding.ICON).symlink_to(ROOT / branding.ICON)
            with self.assertRaisesRegex(ValueError, "unsafe"):
                branding.original_archives(root)

if __name__ == "__main__":
    unittest.main(verbosity=2)

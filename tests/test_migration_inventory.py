import shutil
import tempfile
import unittest
from pathlib import Path

from tools.verify_cx13_migrations import verify_inventory


class MigrationInventoryTests(unittest.TestCase):
    def test_later_migrations_cannot_be_rewritten_or_silently_added(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            shutil.copytree('supabase', root / 'supabase')
            verify_inventory(root)
            path = next(root.glob('supabase/migrations/*_subscription_access.sql'))
            original = path.read_bytes()
            path.write_bytes(original + b'-- changed')
            with self.assertRaises(ValueError):
                verify_inventory(root)
            path.write_bytes(original)
            path.with_name('20261215033100_duplicate.sql').write_bytes(original)
            with self.assertRaises(ValueError):
                verify_inventory(root)

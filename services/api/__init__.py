"""The Vayad API."""

import sys

# Pillow 13.0.0's ImageMath can crash the process (CVE-2026-137940). Vayad never uses it, so
# importing it fails here. Remove this and its test once a release with the fix is pinned.
sys.modules["PIL._imagingmath"] = None  # type: ignore[assignment]

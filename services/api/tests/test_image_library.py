"""The faulty part of the image library stays off until a fixed release is pinned."""

import subprocess
import sys

import pytest

# Pillow up to 13.0.0 crashes the whole process on this division (CVE-2026-137940).
CRASH = """
from PIL import Image, ImageMath
lowest = Image.new("I", (1, 1), -2147483648)
minus_one = Image.new("I", (1, 1), -1)
ImageMath.lambda_eval(lambda args: args["a"] % args["b"], a=lowest, b=minus_one)
"""


@pytest.mark.parametrize("entry", ["services.api", "api.index"])
def test_image_arithmetic_cannot_run_in_the_service(entry: str) -> None:
    result = subprocess.run(
        [sys.executable, "-c", f"import {entry}\n{CRASH}"],
        capture_output=True, text=True, timeout=60, check=False,
    )
    assert result.returncode == 1, "the image library took the process down"
    assert "PIL._imagingmath" in result.stderr

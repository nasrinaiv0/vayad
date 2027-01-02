"""Capture the active simulator display for one ready SwiftUI window."""
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

# The target window reports its native size on each shot. On Xcode 27.2,
# simctl requires a display ID on Duo and the inactive display can be black.
DISPLAYS: dict[str, dict[str, list[str]]] = {
    "iPhone": {"1320 2868": []},
    "iPad": {"2064 2752": []},
    "iPhoneDuo": {"1398 2034": ["--display=1"], "2007 2853": ["--display=3"]},
}


def display(family: str, size: str) -> list[str]:
    if size not in DISPLAYS.get(family, {}):
        raise ValueError(f"Unexpected {family} display size {size!r}")
    return DISPLAYS[family][size]


def capture(family: str, udid: str, ready: Path) -> None:
    size = ready.read_text().strip()
    target = ready.with_suffix(".png")
    panel = display(family, size)
    # XCTest holds this exact view for 300 s. The first screenshot on a busy
    # simulator can take more than a minute. Allow one retry within that wait.
    for attempt in range(2):
        with tempfile.TemporaryDirectory(dir=target.parent) as folder:
            photo = Path(folder) / target.name
            try:
                subprocess.run(["xcrun", "simctl", "io", udid, "screenshot", "--type=png",
                                *panel, str(photo)], check=True, timeout=120)
            except subprocess.TimeoutExpired:
                if attempt:
                    raise
                print(f"Retrying {family} {target.name} while the test keeps the same screen open")
                continue
            with photo.open("rb") as image:
                header = image.read(24)
            if len(header) != 24 or header[:16] != b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR":
                raise ValueError(f"Missing simulator PNG for {target.name}")
            width, height = struct.unpack_from(">II", header, 16)
            if f"{width} {height}" != size:
                raise ValueError(f"Wrong display for {target.name}, expected {size}, got {width} {height}")
            photo.replace(target)
            print(f"{family} {target.name} {width} × {height}")
            return


if __name__ == "__main__":
    capture(sys.argv[1], sys.argv[2], Path(sys.argv[3]))

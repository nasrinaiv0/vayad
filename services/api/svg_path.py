"""Turn the bounded SVG paths of a TemplateSpec into absolute lines and curves for a PDF canvas."""
from __future__ import annotations

import re
from collections.abc import Iterator
from math import atan2, ceil, cos, pi, radians, sin, sqrt, tan
from typing import Literal

Point = tuple[float, float]
Segment = tuple[Literal["M", "L", "C", "Z"], tuple[Point, ...]]

TOKENS = re.compile(r"[MmLlHhVvCcSsQqTtAaZz]|-?(?:\d+\.?\d*|\.\d+)")
SIZES = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2, "A": 7, "Z": 0}


def _arc(start: Point, rx: float, ry: float, turn: float, large: bool, sweep: bool, end: Point) -> Iterator[Segment]:
    """SVG 2 implementation notes B.2.4: endpoint form to centre form, then one cubic per quarter turn."""
    rx, ry = abs(rx), abs(ry)
    if start == end:
        return
    if not rx or not ry:
        yield "L", (end,)
        return
    c, s = cos(radians(turn)), sin(radians(turn))
    dx, dy = (start[0] - end[0]) / 2, (start[1] - end[1]) / 2
    x, y = c * dx + s * dy, c * dy - s * dx
    grow = sqrt(max(1.0, (x / rx) ** 2 + (y / ry) ** 2))
    rx, ry = rx * grow, ry * grow
    below = (rx * y) ** 2 + (ry * x) ** 2
    root = sqrt(max(0.0, (rx * ry) ** 2 - below) / below) * (-1 if large == sweep else 1)
    cx, cy = root * rx * y / ry, -root * ry * x / rx
    mx, my = (start[0] + end[0]) / 2, (start[1] + end[1]) / 2
    first = atan2((y - cy) / ry, (x - cx) / rx)
    span = atan2((-y - cy) / ry, (-x - cx) / rx) - first
    if sweep and span < 0:
        span += 2 * pi
    elif not sweep and span > 0:
        span -= 2 * pi

    def place(px: float, py: float) -> Point:
        px, py = cx + rx * px, cy + ry * py
        return c * px - s * py + mx, s * px + c * py + my

    parts = max(1, ceil(abs(span) / (pi / 2) - 1e-9))
    step = span / parts
    pull = 4 / 3 * tan(step / 4)
    for i in range(parts):
        a, b = first + i * step, first + (i + 1) * step
        yield "C", (place(cos(a) - pull * sin(a), sin(a) + pull * cos(a)),
                    place(cos(b) + pull * sin(b), sin(b) - pull * cos(b)),
                    end if i == parts - 1 else place(cos(b), sin(b)))


def parse_path(d: str) -> list[Segment]:
    """Absolute segments. Raises ValueError for a path a browser would also stop drawing."""
    tokens = TOKENS.findall(d)
    segments: list[Segment] = []
    at = origin = (0.0, 0.0)
    handle: Point | None = None  # last control point, for the smooth commands
    smooth = ""
    i = 0
    command = ""
    while i < len(tokens):
        if tokens[i].isalpha():
            command = tokens[i]
            i += 1
        elif command in ("Z", "z", ""):
            raise ValueError("Unexpected number in a path")
        kind = command.upper()
        values = tokens[i:i + SIZES[kind]]
        if len(values) < SIZES[kind] or any(v.isalpha() for v in values):
            raise ValueError("Incomplete path command")
        i += len(values)
        n = [float(v) for v in values]
        ox, oy = at if command.islower() else (0.0, 0.0)
        reflected = (2 * at[0] - handle[0], 2 * at[1] - handle[1]) if handle and smooth == {"S": "C", "T": "Q"}.get(kind) else at
        before, handle, smooth = at, None, ""
        if kind == "Z":
            segments.append(("Z", ()))
            at = origin
        elif kind == "A":
            at = (n[5] + ox, n[6] + oy)
            segments.extend(_arc(before, n[0], n[1], n[2], bool(n[3]), bool(n[4]), at))
        elif kind in "HV":
            at = (n[0] + ox, at[1]) if kind == "H" else (at[0], n[0] + oy)
            segments.append(("L", (at,)))
        else:
            points = [(x + ox, y + oy) for x, y in zip(n[::2], n[1::2], strict=True)]
            at = points[-1]
            if kind == "M":
                origin = at
                segments.append(("M", (at,)))
                command = "l" if command == "m" else "L"  # further pairs are lines
            elif kind == "L":
                segments.append(("L", (at,)))
            elif kind in "CS":
                first = points[0] if kind == "C" else reflected
                handle, smooth = points[-2], "C"
                segments.append(("C", (first, handle, at)))
            else:
                handle, smooth = (points[0] if kind == "Q" else reflected), "Q"
                q = handle
                segments.append(("C", ((before[0] + 2 * (q[0] - before[0]) / 3, before[1] + 2 * (q[1] - before[1]) / 3),
                                       (at[0] + 2 * (q[0] - at[0]) / 3, at[1] + 2 * (q[1] - at[1]) / 3), at)))
    return segments

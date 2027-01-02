"""Decode external JSON once without silently choosing a duplicate or non-finite value."""

import json
import math
from typing import Any


def _unique(items: list[tuple[str, object]]) -> dict[str, object]:
    result: dict[str, object] = {}
    for key, value in items:
        if key in result:
            raise ValueError("Duplicate response field")
        result[key] = value
    return result


def _finite(raw: str) -> float:
    value = float(raw)
    if not math.isfinite(value):
        raise ValueError("Invalid JSON number")
    return value


def provider_object(raw: bytes) -> dict[str, Any]:
    """The caller enforces the transport's size limit and verifies signed bytes first."""
    try:
        value = json.loads(raw.decode("utf-8"), object_pairs_hook=_unique,
                           parse_float=_finite, parse_constant=_finite)
    except (ValueError, RecursionError):
        raise ValueError("Malformed provider response") from None
    if isinstance(value, dict):
        return value
    raise ValueError("Expected a provider object")

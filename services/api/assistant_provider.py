"""One admitted request to the AI provider for Aries.

The owner's switch, the shared circuit and the provider's own limits decide whether a request is made.
Vayad sets no number of its own. The provider is asked to keep nothing (see `designs._chat`).
"""
from __future__ import annotations

import json
import logging
import os
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from http.client import HTTPException as HTTPTransportError

import psycopg
from fastapi import HTTPException

from .designs import (
    Post,
    ProviderLimitError,
    _chat,
    _default_post,
    configured_models,
    record_design_attempt,
    reserve_design_attempt,
)

log = logging.getLogger("vayad.assistant")

# Above a long answer's usual time and well inside the function's limit.
TIMEOUT_S = 22.0
UNAVAILABLE = "Aries AI is unavailable right now. What works on this device still does."
LIMIT = "The AI service has reached its limit. Try again later."
transport: Post = _default_post


class RefusedError(ValueError):
    """The provider answered with a refusal of its own."""


def configured(env: Mapping[str, str] | None = None) -> bool:
    settings = os.environ if env is None else env
    if (
        settings.get("VAYAD_ARIES_HELP_ENABLED") != "1"
        or not settings.get("VAYAD_OPENROUTER_API_KEY", "").strip()
        or not settings.get("VAYAD_DESIGN_QUOTA_DATABASE_URL", "").strip()
    ):
        return False
    try:
        configured_models(settings.get("VAYAD_OPENROUTER_MODELS", ""))
    except ValueError:
        return False
    return True


class Provider:
    """`answered` records that the provider works, whatever a person's words made it say. Otherwise anyone
    could switch AI off for everybody by asking for broken answers."""

    def __init__(self, key: str, models: tuple[str, ...]) -> None:
        self._key = key
        self._models = models
        self.answered = False

    def ask(self, system: str, data: Mapping[str, object], *, max_tokens: int, temperature: float) -> object:
        """One JSON answer. Everything a person typed travels as quoted data in a single message."""
        return _chat(system, json.dumps(data, ensure_ascii=False), key=self._key, models=self._models,
                     temperature=temperature, max_tokens=max_tokens, timeout=TIMEOUT_S, post=self._post)

    def _post(self, url: str, body: bytes, headers: dict[str, str], timeout: float) -> bytes:
        raw = transport(url, body, headers, timeout)
        message = json.loads(raw)["choices"][0]["message"]
        self.answered = isinstance(message.get("content"), str)
        if not self.answered and isinstance(message.get("refusal"), str):
            self.answered = True
            raise RefusedError
        return raw


@contextmanager
def admitted(subject: str) -> Iterator[Provider]:
    """Reserve a request, hand over the provider, and record whether it answered."""
    if not configured():
        raise HTTPException(503, UNAVAILABLE)
    database_url = os.environ["VAYAD_DESIGN_QUOTA_DATABASE_URL"].strip()
    provider = Provider(os.environ["VAYAD_OPENROUTER_API_KEY"].strip(),
                        configured_models(os.environ.get("VAYAD_OPENROUTER_MODELS", "")))
    attempt = None
    try:
        _, attempt = reserve_design_attempt(database_url, subject, "help")
        if attempt is None:
            raise HTTPException(503, UNAVAILABLE)
        yield provider
    except ProviderLimitError:
        log.warning("assistant provider limit reached")
        raise HTTPException(429, LIMIT) from None
    except (psycopg.Error, OSError, HTTPTransportError, ValueError, TypeError, KeyError,
            IndexError, AttributeError, RecursionError) as exc:
        # Only the kind of fault. The words of a chat never reach a log.
        log.warning("assistant answer unavailable (%s)", type(exc).__name__)
        raise HTTPException(503, UNAVAILABLE) from None
    finally:
        if attempt is not None:
            record_design_attempt(database_url, attempt, succeeded=provider.answered)

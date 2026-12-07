"""Server-side principal verification. Fails closed unless fully configured.

A request carries ``Authorization: Bearer <Supabase access token>`` and
``X-Vayad-Workspace: <workspace id>``. The token must verify against a configured public
JWKS (asymmetric algorithms only: no ``none``/HS* key confusion), with exact issuer and
audience, unexpired, with ``sub`` and ``session_id``. The workspace claim from the client is
only a *request*: membership, role and premium entitlement come from the server-side
resolver. Without JWKS/issuer configuration or a resolver, no principal is ever produced.
"""
from __future__ import annotations

import json
import os
import re
from dataclasses import dataclass
from typing import Literal, Protocol

import jwt
from jwt import PyJWK

from .templates import VerifiedPrincipal

ALLOWED_ALGORITHMS = ("ES256", "RS256", "EdDSA")
WORKSPACE_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
Role = Literal["owner", "admin", "member", "viewer"]


@dataclass(frozen=True)
class Membership:
    role: Role
    premium: bool
    mfa_required: bool


class MembershipResolver(Protocol):
    def resolve(self, subject: str, session_id: str, workspace: str) -> Membership | None:
        """Resolve membership and the current account's verified-factor requirement."""


@dataclass(frozen=True)
class VerifierConfig:
    issuer: str
    audience: str
    keys: dict[str, PyJWK]
    leeway_seconds: int = 30

    @staticmethod
    def from_env() -> VerifierConfig | None:
        issuer = os.getenv("VAYAD_JWT_ISSUER", "")
        jwks = os.getenv("VAYAD_JWKS_JSON", "")
        if not issuer.startswith("https://") or not jwks:
            return None
        return VerifierConfig(issuer, os.getenv("VAYAD_JWT_AUDIENCE", "authenticated"),
                              load_jwks(jwks))


def load_jwks(raw: str) -> dict[str, PyJWK]:
    data = json.loads(raw)
    keys: dict[str, PyJWK] = {}
    for item in data.get("keys", []):
        if item.get("kty") == "oct" or "d" in item:
            raise ValueError("JWKS must contain public asymmetric keys only")
        key = PyJWK(item)
        if key.algorithm_name not in ALLOWED_ALGORITHMS or not item.get("kid"):
            raise ValueError("Unsupported JWKS key")
        keys[item["kid"]] = key
    if not keys:
        raise ValueError("Empty JWKS")
    return keys


def verify(token: str, workspace: str, config: VerifierConfig | None,
           resolver: MembershipResolver | None) -> VerifiedPrincipal | None:
    if config is None or resolver is None or not WORKSPACE_ID.fullmatch(workspace):
        return None
    try:
        header = jwt.get_unverified_header(token)
        key = config.keys.get(str(header.get("kid", "")))
        if key is None or header.get("alg") != key.algorithm_name:
            return None
        claims = jwt.decode(token, key.key, algorithms=[key.algorithm_name],
                            audience=config.audience, issuer=config.issuer,
                            leeway=config.leeway_seconds,
                            options={"require": ["exp", "iat", "sub", "iss", "aud"]})
    except (jwt.PyJWTError, ValueError, TypeError):
        return None
    subject, session = claims.get("sub"), claims.get("session_id")
    if not isinstance(subject, str) or not subject or not isinstance(session, str) or not session:
        return None
    membership = resolver.resolve(subject, session, workspace)
    if membership is None or (membership.mfa_required and claims.get("aal") != "aal2"):
        return None
    return VerifiedPrincipal(subject=subject, workspace=workspace, premium=membership.premium)

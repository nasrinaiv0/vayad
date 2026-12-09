"""Verify Supabase access tokens and resolve a workspace through the user's own RLS context."""
from __future__ import annotations

import json
import logging
import os
import re
import time
from contextlib import closing
from dataclasses import dataclass, field
from http.client import HTTPException, HTTPSConnection
from typing import Annotated, Literal, Protocol, cast

import jwt
from fastapi import Depends, Request
from jwt import PyJWK

ALLOWED_ALGORITHMS = ("ES256", "RS256", "EdDSA")
UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
SIGNED_TOKEN = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
SUPABASE_ISSUER = re.compile(r"https://([a-z0-9-]+(?:\.[a-z0-9-]+)+)/auth/v1")
PUBLISHABLE_KEY = re.compile(r"sb_publishable_[A-Za-z0-9_-]{16,128}")
RPC_PATH = "/rest/v1/rpc/verify_workspace_identity"
MAX_RPC_RESPONSE = 128
Role = Literal["owner", "admin", "member", "viewer"]
log = logging.getLogger(__name__)


@dataclass(frozen=True)
class VerifiedPrincipal:
    """Server-verified identity, workspace role, and active session claims."""

    subject: str
    workspace: str
    premium: bool
    role: Role | None = None
    session_id: str | None = None
    assurance: Literal["aal1", "aal2"] | None = None


def principal(request: Request) -> VerifiedPrincipal | None:
    value = getattr(request.state, "verified_principal", None)
    if isinstance(value, VerifiedPrincipal) and value.subject and value.workspace:
        return value
    return None


Identity = Annotated[VerifiedPrincipal | None, Depends(principal)]


class MembershipResolver(Protocol):
    def resolve(self, token: str, workspace: str) -> Role | None:
        """Return the current role only after checking session, MFA and workspace membership."""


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
        audience = os.getenv("VAYAD_JWT_AUDIENCE", "authenticated")
        if not issuer and not jwks:
            return None
        if not SUPABASE_ISSUER.fullmatch(issuer) or not jwks or not audience.strip():
            log.warning("Invalid workspace identity JWT configuration")
            return None
        try:
            return VerifierConfig(issuer, audience, load_jwks(jwks))
        except (jwt.PyJWTError, ValueError, TypeError):
            log.warning("Invalid workspace identity signing keys")
            return None


@dataclass(frozen=True)
class SupabaseMembershipResolver:
    host: str
    publishable_key: str = field(repr=False)

    @staticmethod
    def from_env(config: VerifierConfig | None) -> SupabaseMembershipResolver | None:
        key = os.getenv("VAYAD_SUPABASE_PUBLISHABLE_KEY", "").strip()
        if config is None:
            return None
        origin = SUPABASE_ISSUER.fullmatch(config.issuer)
        if origin is None:
            log.warning("Invalid workspace identity Data API configuration")
            return None
        if not PUBLISHABLE_KEY.fullmatch(key):
            # The browser's publishable key is the same public key. Use it only when the browser's project
            # URL is the verified issuer's project, and only if it is a publishable (never a secret) key.
            browser_key = os.getenv("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "").strip()
            browser_url = os.getenv("NEXT_PUBLIC_SUPABASE_URL", "").strip().rstrip("/")
            if browser_url != f"https://{origin[1]}" or not PUBLISHABLE_KEY.fullmatch(browser_key):
                if key:
                    log.warning("Invalid workspace identity Data API configuration")
                return None
            key = browser_key
        return SupabaseMembershipResolver(origin[1], key)

    def resolve(self, token: str, workspace: str) -> Role | None:
        # Use TLS directly to the configured project. HTTPConnection does not follow redirects.
        try:
            with closing(HTTPSConnection(self.host, timeout=3)) as conn:
                conn.request("POST", RPC_PATH, body=json.dumps({"requested_workspace": workspace}),
                             headers={"Authorization": f"Bearer {token}",
                                      "apikey": self.publishable_key, "Accept": "application/json",
                                      "Content-Type": "application/json"})
                with conn.getresponse() as response:
                    if response.status != 200:
                        log.warning("Workspace identity lookup returned HTTP %d", response.status)
                        return None
                    if response.headers.get_content_type() != "application/json":
                        return None
                    data = response.read(MAX_RPC_RESPONSE + 1)
        except (HTTPException, OSError) as exc:
            log.warning("Workspace identity lookup failed (%s)", type(exc).__name__)
            return None
        if len(data) > MAX_RPC_RESPONSE:
            return None
        try:
            role = json.loads(data)
        except ValueError:
            return None
        if role in ("owner", "admin", "member", "viewer"):
            return cast(Role, role)
        return None


def load_jwks(raw: str) -> dict[str, PyJWK]:
    data = json.loads(raw)
    if not isinstance(data, dict) or not isinstance(data.get("keys"), list):
        raise TypeError("Invalid JWKS")
    keys: dict[str, PyJWK] = {}
    for item in data["keys"]:
        if not isinstance(item, dict) or item.get("kty") not in ("EC", "RSA", "OKP") or "d" in item:
            raise ValueError("JWKS must contain public asymmetric keys only")
        kid = item.get("kid")
        if not isinstance(kid, str) or not kid or kid in keys or item.get("use", "sig") != "sig":
            raise ValueError("Invalid JWKS key ID or use")
        key = PyJWK(item)
        if key.algorithm_name not in ALLOWED_ALGORITHMS:
            raise ValueError("Unsupported JWKS key")
        keys[kid] = key
    if not keys:
        raise ValueError("Empty JWKS")
    return keys


def verify(token: str, workspace: str, config: VerifierConfig | None,
           resolver: MembershipResolver | None) -> VerifiedPrincipal | None:
    if config is None or resolver is None or not (
        workspace == "personal" or UUID.fullmatch(workspace)
    ) or len(token) >= 8192 or not SIGNED_TOKEN.fullmatch(token):
        return None
    try:
        header = jwt.get_unverified_header(token)
        kid = header.get("kid")
        key = config.keys.get(kid) if isinstance(kid, str) else None
        if key is None or header.get("alg") != key.algorithm_name:
            return None
        claims = jwt.decode(token, key.key, algorithms=[key.algorithm_name],
                            audience=config.audience, issuer=config.issuer,
                            leeway=config.leeway_seconds,
                            options={"require": ["exp", "iat", "sub", "iss", "aud", "session_id"],
                                     "strict_aud": True})
    except (jwt.PyJWTError, ValueError, TypeError, OverflowError):
        return None
    subject, session = claims["sub"], claims["session_id"]
    if (not isinstance(subject, str) or not UUID.fullmatch(subject)
            or not isinstance(session, str) or not UUID.fullmatch(session)
            or type(claims["exp"]) is not int or claims["exp"] <= time.time()
            or type(claims["iat"]) is not int
            or claims.get("role") != "authenticated" or claims.get("is_anonymous") is not False
            or claims.get("aal") not in ("aal1", "aal2")):
        return None
    subject, workspace = subject.lower(), workspace.lower()
    role = resolver.resolve(token, workspace)
    if role is None:
        return None
    scope = f"personal:{subject}" if workspace == "personal" else workspace
    return VerifiedPrincipal(subject=subject, workspace=scope, premium=False, role=role,
                             session_id=session.lower(),
                             assurance="aal2" if claims["aal"] == "aal2" else "aal1")

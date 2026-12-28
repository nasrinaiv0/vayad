"""Verify Supabase access tokens and resolve a workspace through the user's own RLS context."""
from __future__ import annotations

import json
import logging
import os
import re
import time
from contextlib import closing
from dataclasses import dataclass, field
from http.client import HTTPException as TransportError
from http.client import HTTPSConnection
from typing import Annotated, Literal, Protocol, cast

import jwt
from fastapi import Depends, HTTPException, Request
from jwt import PyJWK

ALLOWED_ALGORITHMS = ("ES256", "RS256", "EdDSA")
UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
SIGNED_TOKEN = re.compile(r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+")
SUPABASE_ISSUER = re.compile(r"https://([a-z0-9-]+(?:\.[a-z0-9-]+)+)/auth/v1")
PUBLISHABLE_KEY = re.compile(r"sb_publishable_[A-Za-z0-9_-]{16,128}")
RPC_PATH = "/rest/v1/rpc/verify_workspace_access"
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
    email: str | None = field(default=None, repr=False)
    suspended: bool = False


def principal(request: Request) -> VerifiedPrincipal | None:
    value = getattr(request.state, "verified_principal", None)
    if isinstance(value, VerifiedPrincipal) and value.subject and value.workspace:
        return value
    return None


PublicIdentity = Annotated[VerifiedPrincipal | None, Depends(principal)]


def checked_identity(request: Request, identity: PublicIdentity) -> VerifiedPrincipal | None:
    if getattr(request.state, "membership_unavailable", False):
        raise HTTPException(503, "Session verification temporarily unavailable", headers={"Retry-After": "15"})
    return identity


Identity = Annotated[VerifiedPrincipal | None, Depends(checked_identity)]


def require_subscription(identity: Identity) -> None:
    if identity is None:
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})
    if not identity.premium:
        raise HTTPException(403, "Active subscription required")


def _isolated(request: Request) -> bool:
    return (not os.getenv("VERCEL") and not os.getenv("VERCEL_ENV")
            and request.url.hostname in ("127.0.0.1", "localhost")
            and request.app.state.jwt_config is None and request.app.state.membership_resolver is None)


def demo_enabled(request: Request) -> bool:
    return os.getenv("VAYAD_DEMO_FIXTURES") == "1" and _isolated(request)


def require_fixture(request: Request) -> None:
    if not demo_enabled(request):
        raise HTTPException(404, "Not found")


def _browser_test(request: Request) -> bool:
    return (os.getenv("VAYAD_BROWSER_TEST") == "1" and request.url.hostname == "127.0.0.1"
            and demo_enabled(request))


def require_session(request: Request, identity: PublicIdentity) -> None:
    if checked_identity(request, identity) is None and not _browser_test(request):
        raise HTTPException(401, "Verified session required", headers={"WWW-Authenticate": "Bearer"})


def require_preview(request: Request, identity: Identity) -> None:
    if not _browser_test(request):
        require_subscription(identity)


@dataclass(frozen=True)
class Membership:
    role: Role
    premium: bool
    suspended: bool = False


class MembershipUnavailable(Exception):
    """The identity service could neither confirm nor reject the current session."""


class MembershipResolver(Protocol):
    def resolve(self, token: str, workspace: str) -> Membership | Role | None:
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

    def _lookup(self, path: str, token: str, workspace: str) -> tuple[int, object]:
        # Use TLS directly to the configured project. HTTPConnection does not follow redirects.
        try:
            with closing(HTTPSConnection(self.host, timeout=3)) as conn:
                conn.request("POST", path, body=json.dumps({"requested_workspace": workspace}),
                             headers={"Authorization": f"Bearer {token}",
                                      "apikey": self.publishable_key, "Accept": "application/json",
                                      "Content-Type": "application/json"})
                with conn.getresponse() as response:
                    status = response.status
                    if status not in (200, 404):
                        log.warning("Workspace identity lookup returned HTTP %d", status)
                        if status in (401, 403):
                            return status, None
                        raise MembershipUnavailable
                    if response.headers.get_content_type() != "application/json":
                        raise MembershipUnavailable
                    limit = MAX_RPC_RESPONSE if status == 200 else 2048
                    data = response.read(limit + 1)
            if len(data) > limit:
                raise MembershipUnavailable
            return status, json.loads(data)
        except (TransportError, OSError, ValueError, RecursionError) as exc:
            log.warning("Workspace identity lookup failed (%s)", type(exc).__name__)
            raise MembershipUnavailable from exc

    def resolve(self, token: str, workspace: str) -> Membership | None:
        status, pair = self._lookup(RPC_PATH, token, workspace)
        # During a rolling migration, a missing function can fall back only to the previous
        # session/MFA check for personal Free access. Never retry a denial or issue a paid grant.
        if (status == 404 and workspace == "personal" and isinstance(pair, dict)
                and pair.get("code") == "PGRST202"):
            old_status, role = self._lookup("/rest/v1/rpc/verify_workspace_identity", token, workspace)
            if old_status in (401, 403) or (old_status == 200 and role is None):
                return None
            if old_status == 200 and role == "owner":
                return Membership("owner", False)
            raise MembershipUnavailable
        if status in (401, 403) or (status == 200 and pair is None):
            return None
        # This exact signal follows the session and MFA checks. Only the Apple
        # disconnect handler may use the restricted personal identity.
        if status == 200 and workspace == "personal" and pair == ["deleting", False] and pair[1] is False:
            return Membership("owner", False, suspended=True)
        if (status == 200 and isinstance(pair, list) and len(pair) == 2 and type(pair[1]) is bool
                and pair[0] in ("owner", "admin", "member", "viewer")):
            return Membership(cast(Role, pair[0]), pair[1])
        raise MembershipUnavailable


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
    access = resolver.resolve(token, workspace)
    if access is None:
        return None
    scope = f"personal:{subject}" if workspace == "personal" else workspace
    # Role-only resolvers cannot authorize paid access. No token metadata can grant a plan.
    membership = access if isinstance(access, Membership) else Membership(access, False)
    email = claims.get("email")
    return VerifiedPrincipal(subject=subject, workspace=scope, premium=membership.premium, role=membership.role,
                             session_id=session.lower(), email=email if isinstance(email, str) and email else None,
                             assurance="aal2" if claims["aal"] == "aal2" else "aal1", suspended=membership.suspended)

"""Which mailbox the user connected, read from the OpenID token the provider just issued.

The ID token arrives in the provider's token-endpoint response over a verified TLS connection
this server opened itself, so OpenID Connect Core 3.1.3.7 lets the client rely on TLS instead of
the token signature. The issuer, audience and expiry are still checked, and Google addresses must
be marked verified.
"""
import base64
import json
import re
from datetime import datetime

from .mail import OAuthProviderConfig, valid_email
from .mail_tokens import TokenExchangeError

GOOGLE_ISSUERS = frozenset({"https://accounts.google.com", "accounts.google.com"})
MICROSOFT_ISSUER = re.compile(
    r"https://login\.microsoftonline\.com/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})/v2\.0"
)
MAX_ID_TOKEN_CHARS = 8192


def _unique(pairs: list[tuple[str, object]]) -> dict[str, object]:
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("Ambiguous mailbox identity")
    return result


def _claims(id_token: str) -> dict[str, object]:
    parts = id_token.split(".")
    if (len(id_token) > MAX_ID_TOKEN_CHARS or len(parts) != 3
            or not all(re.fullmatch(r"[a-zA-Z0-9_-]+", part) for part in parts)):
        raise TokenExchangeError("Mail provider did not identify the mailbox")
    encoded = parts[1] + "=" * (-len(parts[1]) % 4)
    try:
        claims = json.loads(base64.urlsafe_b64decode(encoded.encode("ascii")), object_pairs_hook=_unique)
    except (ValueError, UnicodeError, RecursionError):
        raise TokenExchangeError("Mail provider did not identify the mailbox") from None
    if not isinstance(claims, dict):
        raise TokenExchangeError("Mail provider did not identify the mailbox")
    return claims


def connected_mailbox(cfg: OAuthProviderConfig, id_token: str | None, *, now: datetime) -> str:
    """Return the lower-cased address of the mailbox that granted send access."""
    if not id_token:
        raise TokenExchangeError("Mail provider did not identify the mailbox")
    claims = _claims(id_token)
    audience = claims.get("aud")
    expires = claims.get("exp")
    issuer = claims.get("iss")
    audiences = audience if isinstance(audience, list) else [audience]
    # Each provider has exactly one trusted audience in this deployment.
    if (audiences != [cfg.client_id] or claims.get("azp", cfg.client_id) != cfg.client_id
            or not isinstance(expires, int) or isinstance(expires, bool)
            or expires <= now.timestamp() or not isinstance(issuer, str)):
        raise TokenExchangeError("Mail provider identity could not be verified")
    if cfg.name == "gmail":
        if issuer not in GOOGLE_ISSUERS or claims.get("email_verified") is not True:
            raise TokenExchangeError("Mail provider identity could not be verified")
        address = claims.get("email")
    else:
        tenant = MICROSOFT_ISSUER.fullmatch(issuer)
        if not tenant or claims.get("tid", tenant[1]) != tenant[1]:
            raise TokenExchangeError("Mail provider identity could not be verified")
        address = claims.get("email") or claims.get("preferred_username")
    if not isinstance(address, str) or not valid_email(address):
        raise TokenExchangeError("Mail provider did not identify the mailbox")
    return address.lower()

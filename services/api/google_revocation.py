"""Withdraw Vayad's access to a Google mailbox at Google, after a disconnect or when an account is deleted.

Google's contract: developers.google.com/identity/protocols/oauth2/web-server#tokenrevoke
Google withdraws everything the person allowed Vayad's project, for every key it gave out. So never call this
while something else still uses the same mailbox, and never when a mailbox is only connected again.
"""
from urllib.parse import urlencode

from .mail import Transport

GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke"


def withdraw_google(refresh: str, transport: Transport) -> bool:
    """True once the key no longer works. Google answers 400 for one that was withdrawn before."""
    try:
        status, _, _ = transport.post(GOOGLE_REVOKE_URL, headers={"Content-Type": "application/x-www-form-urlencoded"},
                                      body=urlencode({"token": refresh}).encode("ascii"))
    except OSError:
        return False
    return status in (200, 400)

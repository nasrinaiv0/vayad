"""Mailbox access is sealed to one mailbox and never shows itself."""
from dataclasses import replace
from datetime import UTC, datetime
from uuid import UUID

import pytest

from services.api.mail import GMAIL_SCOPES, MailCredentialUnavailable
from services.api.mail_vault import MailCredentialKeys
from services.api.mailbox_vault import MailboxBinding, OAuthAccess, PasswordAccess, seal, unseal

KEYS = MailCredentialKeys(1, {1: b"k" * 32})
BOX = MailboxBinding(UUID(int=1), UUID(int=2), "yahoo", "studio@example.test")
PASSWORD = PasswordAccess(host="smtp.mail.yahoo.com", port=465, username="studio@example.test", password="abcd efgh")
OAUTH = OAuthAccess(access="access-token", refresh="refresh-token", expires_at=datetime(2026, 12, 23, tzinfo=UTC), scopes=sorted(GMAIL_SCOPES))


@pytest.mark.parametrize("access", [PASSWORD, OAUTH])
def test_access_opens_for_its_own_mailbox(access: PasswordAccess | OAuthAccess) -> None:
    envelope = seal(KEYS, BOX, access)
    assert unseal(KEYS, BOX, envelope) == access
    assert b"efgh" not in envelope and b"token" not in envelope and envelope != seal(KEYS, BOX, access)


@pytest.mark.parametrize("other", [
    replace(BOX, owner=UUID(int=9)), replace(BOX, mailbox=UUID(int=9)), replace(BOX, provider="other"), replace(BOX, address="b@example.test")])
def test_a_copied_envelope_does_not_open_for_another_mailbox(other: MailboxBinding) -> None:
    with pytest.raises(MailCredentialUnavailable):
        unseal(KEYS, other, seal(KEYS, BOX, PASSWORD))


def test_a_changed_envelope_or_key_is_refused() -> None:
    envelope = seal(KEYS, BOX, PASSWORD)
    for bad in (envelope[:-1] + bytes([envelope[-1] ^ 1]), envelope[:20], b"\x02" + envelope[1:]):
        with pytest.raises(MailCredentialUnavailable):
            unseal(KEYS, BOX, bad)
    with pytest.raises(MailCredentialUnavailable):
        unseal(MailCredentialKeys(1, {1: b"x" * 32}), BOX, envelope)
    rotated = MailCredentialKeys(2, {1: b"k" * 32, 2: b"n" * 32})
    assert unseal(rotated, BOX, envelope) == PASSWORD


def test_secrets_stay_out_of_printed_values() -> None:
    assert "efgh" not in repr(PASSWORD) and "token" not in repr(OAUTH)

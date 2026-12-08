import base64
import hashlib
from dataclasses import replace
from unittest.mock import MagicMock
from urllib.parse import parse_qs, urlsplit

import pytest
from psycopg.pq import TransactionStatus

from services.api.auth import VerifiedPrincipal
from services.api.mail import GMAIL_SCOPES, OAuthProviderConfig
from services.api.mail_oauth import begin_mail_authorization, complete_mail_authorization

CALLBACK = "https://vayad.example/mail/callback"
ALLOWLIST = frozenset({CALLBACK})
KEY = b"fixture-mail-authorization-key-in-tests"
CONFIG = OAuthProviderConfig(
    name="gmail", authorize_url="https://accounts.google.com/o/oauth2/v2/auth",
    token_url="https://oauth2.googleapis.com/token", scopes=GMAIL_SCOPES,
    client_id="fictional-oauth-client.apps.exampleusercontent.com", redirect_uri=CALLBACK,
)
OWNER = VerifiedPrincipal(
    subject="91000000-0000-4000-8000-000000000001", workspace="98200000-0000-4000-8000-000000000001",
    premium=False, role="owner", session_id="92000000-0000-4000-8000-000000000001", assurance="aal1",
)


def test_mail_authorization_commits_only_a_bound_digest_and_derives_pkce() -> None:
    db = MagicMock(autocommit=True)
    db.info.transaction_status = TransactionStatus.IDLE
    db.execute.return_value.fetchone.return_value = (True,)
    start = begin_mail_authorization(db, cfg=CONFIG, principal=OWNER, key=KEY, redirect_allowlist=ALLOWLIST)
    begin_arguments = db.execute.call_args.args[1]
    verifier = complete_mail_authorization(
        db, cfg=CONFIG, principal=OWNER, state=start.state, key=KEY, redirect_allowlist=ALLOWLIST,
    )
    assert begin_arguments == db.execute.call_args.args[1]
    digest = begin_arguments[-1]
    assert len(digest) == 32
    assert verifier.encode() not in digest and start.state.encode() not in digest
    params = parse_qs(urlsplit(start.url).query)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
    assert params["code_challenge"] == [challenge]
    assert params["code_challenge_method"] == ["S256"]
    assert params["scope"] == [" ".join(GMAIL_SCOPES)]
    assert params["state"] == [start.state]

    db.execute.return_value.fetchone.return_value = (False,)
    with pytest.raises(PermissionError):
        complete_mail_authorization(db, cfg=CONFIG, principal=OWNER, state=start.state,
                                    key=KEY, redirect_allowlist=ALLOWLIST)


def test_mail_authorization_rejects_unapproved_configuration_and_personal_actor() -> None:
    db = MagicMock()
    for invalid in (replace(CONFIG, token_url="https://example.test/token"),
                    replace(CONFIG, scopes=("https://mail.google.com/",)),
                    replace(CONFIG, redirect_uri="https://example.test/oauth")):
        with pytest.raises(ValueError):
            begin_mail_authorization(db, cfg=invalid, principal=OWNER, key=KEY, redirect_allowlist=ALLOWLIST)
    with pytest.raises(PermissionError):
        begin_mail_authorization(db, cfg=CONFIG, principal=replace(OWNER, workspace="personal:" + OWNER.subject),
                                 key=KEY, redirect_allowlist=ALLOWLIST)
    db.execute.assert_not_called()


def test_oauth_state_cannot_be_consumed_in_an_outer_transaction() -> None:
    db = MagicMock(autocommit=True)
    db.info.transaction_status = TransactionStatus.INTRANS
    with pytest.raises(ValueError, match="idle autocommit"):
        complete_mail_authorization(db, cfg=CONFIG, principal=OWNER, state="a" * 43,
                                    key=KEY, redirect_allowlist=ALLOWLIST)
    db.execute.assert_not_called()

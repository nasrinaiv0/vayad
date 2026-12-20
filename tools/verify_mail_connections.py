"""Connect, reconnect and disconnect a mailbox end to end on the disposable CI database.

The provider is a local sandbox transport: it checks the PKCE proof and answers like Google's
token endpoint. No network request is made and no real account is involved.
"""
import base64
import hashlib
import json
import os
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit
from uuid import UUID

import psycopg
from psycopg.errors import InsufficientPrivilege

from services.api.auth import VerifiedPrincipal
from services.api.mail import GMAIL_SCOPES, MailCredentialUnavailable, OAuthProviderConfig
from services.api.mail_connections import (
    MailCompletion,
    MailConnectionView,
    MailSetup,
    disconnect,
    finish_connection,
    list_connections,
    redirect_uri,
    start_connection,
)
from services.api.mail_oauth import PROVIDERS
from services.api.mail_vault import MailConnection, MailCredentialKeys, PostgresMailVault

DATABASE = "vayad_snapshot_rehearsal"
WORKSPACE = "98500000-0000-4000-8000-000000000001"
OWNER = VerifiedPrincipal(subject="91000000-0000-4000-8000-000000000001", workspace=WORKSPACE, premium=False,
                          role="owner", session_id="92000000-0000-4000-8000-000000000001", assurance="aal1")
VIEWER = replace(OWNER, subject="91000000-0000-4000-8000-000000000002", role="viewer")
ORIGIN = "https://vayad.example"
CLIENT_ID = "sandbox-client.apps.example"


class SandboxGoogle:
    """Answers the token endpoint once per code, only with the matching PKCE verifier."""

    def __init__(self) -> None:
        self.challenges: dict[str, str] = {}
        self.issued = 0

    def authorize(self, url: str) -> tuple[str, str]:
        query = parse_qs(urlsplit(url).query)
        assert query["client_id"] == [CLIENT_ID] and query["code_challenge_method"] == ["S256"]
        assert query["redirect_uri"] == [redirect_uri(ORIGIN, "gmail")]
        code = "sandbox-code-" + str(len(self.challenges))
        self.challenges[code] = query["code_challenge"][0]
        return code, query["state"][0]

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        assert url == PROVIDERS["gmail"][1]
        form = {k: v[0] for k, v in parse_qs(body.decode()).items()}
        challenge = self.challenges.pop(form["code"])
        proof = base64.urlsafe_b64encode(hashlib.sha256(form["code_verifier"].encode()).digest()).decode().rstrip("=")
        assert proof == challenge, "PKCE verifier did not match"
        self.issued += 1
        claims = {"iss": "https://accounts.google.com", "aud": CLIENT_ID, "email": "Owner@Example.test",
                  "email_verified": True, "exp": int((datetime.now(UTC) + timedelta(hours=1)).timestamp())}
        token = "h." + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=") + ".s"
        return 200, {}, json.dumps({
            "access_token": f"sandbox-access-{self.issued}", "refresh_token": "sandbox-refresh", "expires_in": 3600,
            "token_type": "Bearer", "scope": " ".join(GMAIL_SCOPES), "id_token": token,
        }).encode()


def main() -> None:
    authorize, token, scopes = PROVIDERS["gmail"]
    cfg = OAuthProviderConfig("gmail", authorize, token, scopes, CLIENT_ID, redirect_uri(ORIGIN, "gmail"))
    keys = MailCredentialKeys(1, {1: os.urandom(32)})
    setup = MailSetup("", os.urandom(32), keys, ORIGIN, {"gmail": (cfg, "sandbox-secret")})
    google = SandboxGoogle()

    with psycopg.connect(dbname=DATABASE, autocommit=True) as db:
        db.execute("set role vayad_mail_oauth")
        assert list_connections(db, OWNER) == []

        def failed_install() -> None:
            code, state = google.authorize(start_connection(db, setup, OWNER, "gmail"))
            completion = MailCompletion(code=code, state=state)
            unavailable = replace(setup, keys=MailCredentialKeys(1, {}))
            try:
                finish_connection(db, unavailable, OWNER, "gmail", completion, google, datetime.now(UTC))
            except MailCredentialUnavailable:
                pass
            else:
                raise AssertionError("An unavailable key installed a mailbox")
            try:
                finish_connection(db, setup, OWNER, "gmail", completion, google, datetime.now(UTC))
            except PermissionError:
                pass
            else:
                raise AssertionError("A failed vault write reopened spent authorization state")

        failed_install()
        assert list_connections(db, OWNER) == [], "A failed connection left an empty mailbox"
        code, state = google.authorize(start_connection(db, setup, OWNER, "gmail"))
        first = finish_connection(db, setup, OWNER, "gmail", MailCompletion(code=code, state=state), google,
                                  datetime.now(UTC))
        assert (first.sender, first.status, first.ready) == ("owner@example.test", "connected", True)
        try:
            finish_connection(db, setup, OWNER, "gmail", MailCompletion(code=code, state=state), google,
                              datetime.now(UTC))
        except PermissionError:
            pass
        else:
            raise AssertionError("A used authorization state was accepted twice")

        code, state = google.authorize(start_connection(db, setup, OWNER, "gmail"))
        again = finish_connection(db, setup, OWNER, "gmail", MailCompletion(code=code, state=state), google,
                                  datetime.now(UTC))
        assert again.id == first.id and again.ready, "Reconnecting created a second mailbox"

        try:
            start_connection(db, setup, VIEWER, "gmail")
        except (InsufficientPrivilege, PermissionError):
            pass
        else:
            raise AssertionError("A viewer started a mailbox connection")

        mailbox = MailConnection(UUID(WORKSPACE), first.id, "gmail", "owner@example.test")
        with psycopg.connect(dbname=DATABASE, autocommit=True) as delivery:
            vault = PostgresMailVault(delivery, mailbox, keys)
            assert vault.access_token(mailbox.ref, provider="gmail", sender=mailbox.sender) == "sandbox-access-3"
            failed_install()
            assert list_connections(db, OWNER) == [again], "A failed reconnect changed mailbox state"
            assert vault.access_token(mailbox.ref, provider="gmail", sender=mailbox.sender) == "sandbox-access-3"

            # The database has returned a ready row after installation. Fail only its final
            # validation and verify rollback from a different database session.
            code, state = google.authorize(start_connection(db, setup, OWNER, "gmail"))
            completion = MailCompletion(code=code, state=state)
            with patch.object(MailConnectionView, "model_validate",
                              side_effect=MailCredentialUnavailable("Synthetic readback failure")) as readback:
                try:
                    finish_connection(db, setup, OWNER, "gmail", completion, google, datetime.now(UTC))
                except MailCredentialUnavailable:
                    pass
                else:
                    raise AssertionError("A failed readback committed the replacement")
                readback.assert_called_once()
                assert readback.call_args.args[0]["ready"] is True
            assert list_connections(db, OWNER) == [again]
            assert vault.access_token(mailbox.ref, provider="gmail", sender=mailbox.sender) == "sandbox-access-3"
            try:
                finish_connection(db, setup, OWNER, "gmail", completion, google, datetime.now(UTC))
            except PermissionError:
                pass
            else:
                raise AssertionError("Readback failure reopened spent authorization state")

            revoked = disconnect(db, OWNER, first.id)
            assert revoked.status == "revoked" and not revoked.ready
            try:
                vault.access_token(mailbox.ref, provider="gmail", sender=mailbox.sender)
            except MailCredentialUnavailable:
                pass
            else:
                raise AssertionError("A disconnected mailbox still released its token")
        assert list_connections(db, OWNER) == []
    print("Mailbox connect, reconnect, replay, viewer and disconnect checks passed.")


if __name__ == "__main__":
    main()

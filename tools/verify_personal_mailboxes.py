"""Connect a mailbox, email a draft from it and disconnect, through the real API and a disposable database.

The mail server and Google's token endpoint are stand-ins in this process. No network request is made.
Usage: python -m tools.verify_personal_mailboxes [connection string]
"""
import base64
import json
import os
import sys
from datetime import UTC, datetime, timedelta
from typing import Any
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import psycopg
from fastapi.testclient import TestClient

from services.api import mailbox_send, mailbox_store, mailboxes, main
from services.api.auth import VerifiedPrincipal, checked_identity
from services.api.designs import BUILT_IN
from services.api.mail import GMAIL_SCOPES
from services.api.mailbox_vault import PasswordAccess
from services.api.tests.test_design_pdf import body as invoice

DATABASE = sys.argv[1] if len(sys.argv) > 1 else "dbname=vayad_snapshot_rehearsal"
OWNER = "d1000000-0000-4000-8000-000000000001"
PERSON = VerifiedPrincipal(subject=OWNER, workspace=f"personal:{OWNER}", premium=True, role="owner",
                           session_id="d2000000-0000-4000-8000-000000000001", assurance="aal1", email="mailbox@example.test")
connect = psycopg.connect


class Google:
    renewals = 0

    def post(self, url: str, *, headers: dict[str, str], body: bytes) -> tuple[int, dict[str, str], bytes]:
        form = parse_qs(body.decode())
        answer: dict[str, Any] = {"access_token": "first", "expires_in": 1, "token_type": "Bearer", "scope": " ".join(GMAIL_SCOPES)}
        if form["grant_type"] == ["refresh_token"]:
            Google.renewals += 1
            answer |= {"access_token": "renewed", "expires_in": 3600}
        else:
            claims = {"iss": "https://accounts.google.com", "aud": "sandbox-client", "email": "Studio@Example.test", "email_verified": True,
                      "exp": int((datetime.now(UTC) + timedelta(hours=1)).timestamp())}
            answer |= {"refresh_token": "refresh", "id_token": "h." + base64.urlsafe_b64encode(json.dumps(claims).encode()).decode().rstrip("=") + ".s"}
        return 200, {}, json.dumps(answer).encode()


def main_check() -> None:
    sent: list[str] = []

    def gmail(url: str, body: bytes, headers: dict[str, str]) -> int:
        sent.append(headers["Authorization"])
        return 200

    def smtp(access: PasswordAccess, sender: str, to: str, message: bytes) -> str:
        sent.append(access.password)
        return "unknown"

    key = base64.urlsafe_b64encode(os.urandom(32)).decode()
    with connect(DATABASE) as db:
        row = db.execute("select session_user::text").fetchone()
        assert row is not None
        login = row[0]
    env = {"VAYAD_MAILBOXES_ENABLED": "1", "VAYAD_PUBLIC_ORIGIN": "https://vayad.example", "VAYAD_MAIL_STATE_KEY": key,
           "VAYAD_MAIL_CREDENTIAL_KEYS": f"1:{key}", "VAYAD_MAIL_CREDENTIAL_ACTIVE_KEY": "1",
           "VAYAD_MAILBOX_DATABASE_URL": "postgresql://vayad_mailbox_login@db.fixture.example/fixtures",
           "VAYAD_GMAIL_CLIENT_ID": "sandbox-client", "VAYAD_GMAIL_CLIENT_SECRET": "sandbox-secret"}
    main.app.dependency_overrides[checked_identity] = lambda: PERSON
    http = TestClient(main.app, base_url="https://localhost")

    def call(path: str, body: object = None, expected: int = 200) -> Any:
        answer = http.get(path) if body is None else http.post(path, json=body)
        assert answer.status_code == expected, (path, answer.status_code, answer.text)
        return answer.json()

    def email(mailbox: str, expected: int = 200) -> Any:
        return call("/api/v1/draft/email", {"draft": invoice(BUILT_IN["emerald"]), "mailbox_id": mailbox, "to": "client@example.test",
                                            "send_id": "93000000-0000-4000-8000-000000000001"}, expected)

    with (patch.dict(os.environ, env), patch.object(mailbox_store, "LOGIN", login), patch.object(mailboxes, "check", lambda access: None),
          patch.object(psycopg, "connect", lambda *_, **__: connect(DATABASE, prepare_threshold=None)),
          patch.object(mailboxes, "transport", Google()), patch.object(mailbox_send, "token_transport", Google()),
          patch.object(mailbox_send, "post", gmail), patch.object(mailbox_send, "deliver", smtp)):
        root = "/api/v1/mailboxes"
        assert call(root)["items"] == []
        state = parse_qs(urlsplit(call(f"{root}/gmail/authorize", {})["authorization_url"]).query)["state"][0]
        google = call(f"{root}/gmail/complete", {"code": "code", "state": state})
        call(f"{root}/gmail/complete", {"code": "code", "state": state}, 409)
        assert google["address"] == "studio@example.test"
        yahoo = call(f"{root}/password", {"provider": "yahoo", "address": "Second@Example.test", "password": "abcd efgh"})
        assert [box["id"] for box in call(root)["items"]] == [google["id"], yahoo["id"]]

        email(google["id"])
        email(google["id"])
        assert sent == ["Bearer renewed"] and Google.renewals == 1, "An accepted email was sent twice, or old access was used"
        email(yahoo["id"], 502)
        email(yahoo["id"], 409)
        assert sent == ["Bearer renewed", "abcdefgh"], "An unknown result was sent again"

        for box in (google, yahoo):
            left = call(f"{root}/{box['id']}/disconnect", {})
        assert left["items"] == []
        email(google["id"], 404)
    print("Personal mailbox connect, renew, send once, unknown result and disconnect checks passed.")


if __name__ == "__main__":
    main_check()

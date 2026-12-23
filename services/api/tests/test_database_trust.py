import ssl
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from pathlib import Path

import psycopg
import pytest

from services.api import designs
from services.api.database import DATABASE_CA, connection_fault

# Published by Supabase as prod-ca-2021.crt.
SUPABASE_ROOT = "807025ad50d4ed219d2c9c7d299c004f824eb00cf7f65afef607d07b72e6cafa"
# Other tools connect only to disposable local databases.
SOURCES = (*Path("services/api").glob("*.py"), Path("tools/disconnect_apple.py"))


def test_database_certificate_authority_is_the_published_one() -> None:
    der = ssl.PEM_cert_to_DER_cert(Path(DATABASE_CA).read_text())
    assert sha256(der).hexdigest() == SUPABASE_ROOT
    context = ssl.create_default_context(cafile=DATABASE_CA)
    [root] = context.get_ca_certs()
    expires = datetime.fromtimestamp(ssl.cert_time_to_seconds(str(root["notAfter"])), UTC)
    assert expires > datetime.now(UTC) + timedelta(days=180), "Replace the database certificate authority"


def test_every_server_connection_uses_it() -> None:
    connected = [source for source in SOURCES if "psycopg.connect(" in source.read_text()]
    assert connected
    for source in connected:
        text = source.read_text()
        assert text.count("psycopg.connect(") == text.count("sslrootcert=DATABASE_CA"), source.name
        assert 'sslrootcert="system"' not in text, source.name


@pytest.mark.parametrize(("message", "fault"), [
    ("SSL error: certificate verify failed", "certificate"),
    ('FATAL: password authentication failed for user "synthetic"', "login"),
    ("connection timeout expired", "timeout"),
    ("failed to resolve host 'private.example.test'", "address"),
    ("server closed the connection unexpectedly", "other"),
])
def test_connection_fault_names_the_cause_only(message: str, fault: str) -> None:
    assert connection_fault(psycopg.OperationalError(message)) == fault


def test_unavailable_switches_log_the_cause_without_details(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture,
) -> None:
    def refuse(*_: object, **__: object) -> None:
        raise psycopg.OperationalError("connection to private.example.test failed: certificate verify failed")

    monkeypatch.setattr(psycopg, "connect", refuse)
    monkeypatch.setattr(designs, "_switches", None)
    env = {"VAYAD_DESIGN_QUOTA_DATABASE_URL": "postgresql://synthetic:synthetic@private.example.test/vayad"}
    assert designs.ai_switches(env) == designs.AiSwitches()
    monkeypatch.setattr(designs, "_switches", None)
    assert "(OperationalError, certificate)" in caplog.text
    assert "private.example.test" not in caplog.text

"""Signing in to and sending through a mailbox: TLS only, public addresses only, truthful results."""
import logging
import socket
import ssl
from collections.abc import Iterator
from pathlib import Path

import pytest

from services.api import mailbox_smtp
from services.api.mailbox_smtp import (
    MailServer,
    SignInRefused,
    Unreachable,
    check,
    deliver,
    public_address,
)
from services.api.mailbox_vault import PasswordAccess
from services.api.tests.smtp_server import NAME, SmtpServer, certificate

MESSAGE = b"Subject: Hi\r\n\r\nHello\r\n"


@pytest.fixture
def server(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[SmtpServer]:
    pem = certificate(tmp_path)
    running = SmtpServer(pem)
    monkeypatch.setattr(mailbox_smtp, "PORTS", {running.port: "implicit"})
    monkeypatch.setattr(mailbox_smtp, "public_address", lambda host: "127.0.0.1")
    monkeypatch.setattr(mailbox_smtp, "tls_context", lambda: ssl.create_default_context(cafile=str(pem)))
    yield running
    running.close()


def access(server: SmtpServer, *, host: str = NAME, port: int | None = None, password: str = "app-password") -> PasswordAccess:
    return PasswordAccess(host=host, port=port or server.port, username="studio@example.test", password=password)


def send(server: SmtpServer) -> str:
    return deliver(access(server), "studio@example.test", "client@example.test", MESSAGE)


def test_checking_a_mailbox_signs_in_and_sends_nothing(server: SmtpServer) -> None:
    check(access(server))
    assert server.logins == [("studio@example.test", "app-password")] and server.messages == []


def test_a_message_is_handed_over_once(server: SmtpServer) -> None:
    assert send(server) == "accepted"
    [(sender, recipient, body)] = server.messages
    assert "<studio@example.test>" in sender and "<client@example.test>" in recipient and body == MESSAGE


def test_the_password_waits_for_an_upgrade_to_tls(server: SmtpServer, monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    pem = tmp_path / f"{NAME}.pem"
    upgraded, plain = SmtpServer(pem, implicit=False), SmtpServer(pem, implicit=False, starttls=False)
    monkeypatch.setattr(mailbox_smtp, "PORTS", {upgraded.port: "starttls", plain.port: "starttls"})
    check(access(upgraded))
    assert upgraded.commands[:3] == ["EHLO", "STARTTLS", "EHLO"] and len(upgraded.logins) == 1
    with pytest.raises(Unreachable):
        check(access(plain))
    assert plain.logins == []
    upgraded.close()
    plain.close()


def test_a_wrong_certificate_never_sees_the_password(server: SmtpServer) -> None:
    with pytest.raises(Unreachable):
        check(access(server, host="other.example.test"))
    assert server.logins == []


def test_a_refused_password_is_named_and_never_logged(server: SmtpServer, caplog: pytest.LogCaptureFixture) -> None:
    with caplog.at_level(logging.DEBUG), pytest.raises(SignInRefused) as refused:
        check(access(server, password="my-real-password"))
    assert "my-real-password" not in caplog.text + str(refused.value) and "secret-detail" not in caplog.text + str(refused.value)
    assert refused.value.__cause__ is None and refused.value.__suppress_context__


@pytest.mark.parametrize(("step", "reply", "outcome"), [
    ("MAIL", "550 no", "refused"), ("RCPT", "550 no such user", "refused"), ("DATA", "554 no", "refused"), ("BODY", "552 too big", "refused"),
    ("MAIL", "452 4.3.1 Try later", "later"), ("RCPT", "450 4.2.0 Try later", "later"),
    ("DATA", "451 4.3.0 Try later", "later"), ("BODY", "451 4.3.0 Try later", "later"),
    ("RCPT", "550 5.1.1 Recipient unknown", "bad_recipient"), ("RCPT", "550 5.1.10 Other", "refused"),
    ("BODY", "drop", "unknown")])
def test_only_a_lost_answer_is_unknown(server: SmtpServer, step: str, reply: str, outcome: str) -> None:
    server.replies[step] = reply
    assert send(server) == outcome


def test_an_unreachable_server_sends_nothing(server: SmtpServer) -> None:
    server.close()
    with pytest.raises(Unreachable):
        deliver(access(server, port=1), "a@example.test", "b@example.test", MESSAGE)


@pytest.mark.parametrize("address", ["127.0.0.1", "10.0.0.5", "169.254.169.254", "192.168.1.4", "100.64.0.1", "::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0"])
def test_a_name_for_an_internal_address_is_refused(monkeypatch: pytest.MonkeyPatch, address: str) -> None:
    family = socket.AF_INET6 if ":" in address else socket.AF_INET
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0)), (family, socket.SOCK_STREAM, 6, "", (address, 0))])
    with pytest.raises(Unreachable):
        public_address("mail.example.test")


def test_a_public_name_gives_its_address(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(socket, "getaddrinfo", lambda *a, **k: [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("93.184.216.34", 0))])
    assert public_address("mail.example.test") == "93.184.216.34"


@pytest.mark.parametrize("host", ["localhost", "127.0.0.1", "[::1]", "mail", "a..b.test", "mail.example.test:25", "http://mail.example.test", "-a.test", "mail.internal", "x.local"])
def test_only_public_host_names_are_accepted(host: str) -> None:
    with pytest.raises(ValueError):
        MailServer(host=host, port=465)


def test_only_the_two_mail_ports_are_accepted() -> None:
    assert MailServer(host="MAIL.example.com", port=587).host == "mail.example.com"
    for port in (25, 80, 2525, 5432):
        with pytest.raises(ValueError):
            MailServer(host="mail.example.com", port=port)

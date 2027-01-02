"""Sign in to a person's mailbox with an app password, and hand over one message.

The connection is always encrypted before the password is used. A person can name any mail server, so the name
is looked up once, every address behind it must be public, and that same address is the one connected to.
"""
import logging
import re
import smtplib
import socket
import ssl
from collections.abc import Mapping
from ipaddress import IPv6Address, ip_address
from typing import Annotated, Literal

from pydantic import AfterValidator

from .domain import StrictModel
from .mailbox_vault import PasswordAccess

log = logging.getLogger("vayad.mailboxes")

TIMEOUT_S = 10.0
OWN_NAME = "vayad.nasrinai.com"  # what Vayad calls itself to a mail server
PORTS: Mapping[int, Literal["implicit", "starttls"]] = {465: "implicit", 587: "starttls"}
HOST = re.compile(r"(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")
PRIVATE_NAMES = (".local", ".localhost", ".internal", ".intranet", ".lan", ".home", ".corp", ".arpa")
Outcome = Literal["accepted", "refused", "unknown", "later", "bad_recipient"]


class Unreachable(Exception):
    """No sign-in happened, so nothing was sent."""


class SignInRefused(Exception):
    """The mail server did not accept the address and password."""


def _host(value: str) -> str:
    host = value.strip().lower()
    if not HOST.fullmatch(host) or host.endswith(PRIVATE_NAMES):
        raise ValueError("Enter the mail server's name, such as smtp.example.com")
    return host


def _port(value: int) -> int:
    if value not in PORTS:
        raise ValueError("Use port 465 or 587")
    return value


class MailServer(StrictModel):
    host: Annotated[str, AfterValidator(_host)]
    port: Annotated[int, AfterValidator(_port)]


def public_address(host: str) -> str:
    try:
        found = {str(entry[4][0]) for entry in socket.getaddrinfo(host, None, type=socket.SOCK_STREAM)}
    except (OSError, UnicodeError):
        raise Unreachable("address") from None
    addresses = [ip_address(value.partition("%")[0]) for value in found]
    for address in addresses:
        actual = address.ipv4_mapped or address if isinstance(address, IPv6Address) else address
        if not actual.is_global or actual.is_multicast:
            raise Unreachable("private address")
    usable = sorted(str(address) for address in addresses if address.version == 4)
    if not usable:
        raise Unreachable("address")
    return usable[0]


def tls_context() -> ssl.SSLContext:
    return ssl.create_default_context()


class _Connection(smtplib.SMTP):
    """Connects to the address that was checked, and still verifies the certificate against the server's name."""
    def __init__(self, server: PasswordAccess, address: str, context: ssl.SSLContext) -> None:
        self._address, self._context, self._implicit = address, context, PORTS[server.port] == "implicit"
        self._name = server.host
        super().__init__(server.host, server.port, local_hostname=OWN_NAME, timeout=TIMEOUT_S)

    def _get_socket(self, host: str, port: int, timeout: float) -> socket.socket:
        plain = socket.create_connection((self._address, port), timeout)
        if not self._implicit:
            return plain
        try:
            return self._context.wrap_socket(plain, server_hostname=self._name)
        except BaseException:
            plain.close()
            raise


def _open(access: PasswordAccess) -> smtplib.SMTP:
    if access.port not in PORTS:
        raise Unreachable("port")
    address, context = public_address(access.host), tls_context()
    try:
        connection = _Connection(access, address, context)
    except (smtplib.SMTPException, OSError):
        raise Unreachable("connection") from None
    try:
        if PORTS[access.port] == "starttls":
            connection.starttls(context=context)
        connection.login(access.username, access.password)
    except smtplib.SMTPAuthenticationError as error:
        connection.close()
        if error.smtp_code < 500:
            raise Unreachable("busy") from None
        raise SignInRefused("sign-in refused") from None
    except (smtplib.SMTPException, OSError, ValueError):
        connection.close()
        raise Unreachable("connection") from None
    return connection


def _leave(connection: smtplib.SMTP) -> None:
    try:
        connection.quit()
    except (smtplib.SMTPException, OSError):
        connection.close()


def check(access: PasswordAccess) -> None:
    """Prove that the address and password work. Sends nothing."""
    _leave(_open(access))


def deliver(access: PasswordAccess, sender: str, recipient: str, message: bytes) -> Outcome:
    """Hand over one message. "unknown" means the answer was lost after the message may have been taken."""
    connection = _open(access)
    try:
        connection.sendmail(sender, [recipient], message)
    except (smtplib.SMTPRecipientsRefused, smtplib.SMTPSenderRefused, smtplib.SMTPDataError) as error:
        log.info("mailbox refused a message (%s)", type(error).__name__)
        connection.close()
        # SMTP 4xx explicitly rejects this attempt. A dropped connection is ambiguous.
        if isinstance(error, smtplib.SMTPRecipientsRefused):
            code, detail = error.recipients[recipient]
            if 500 <= code < 600 and detail.split(maxsplit=1)[:1] == [b"5.1.1"]:
                return "bad_recipient"  # RFC 3463, bad destination mailbox address
        else:
            code = error.smtp_code
        return "later" if 400 <= code < 500 else "refused"
    except (smtplib.SMTPException, OSError) as error:
        log.warning("mailbox result unknown (%s)", type(error).__name__)
        connection.close()
        return "unknown"
    _leave(connection)
    return "accepted"

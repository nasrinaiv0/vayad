"""A small TLS mail server for tests. It listens on this machine only and records what it was sent."""
import socket
import ssl
import threading
from base64 import b64decode
from datetime import UTC, datetime, timedelta
from ipaddress import ip_address
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.x509.oid import NameOID

NAME = "mail.example.test"


def certificate(folder: Path, name: str = NAME) -> Path:
    key = ec.generate_private_key(ec.SECP256R1())
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, name)])
    now = datetime.now(UTC)
    cert = (x509.CertificateBuilder().subject_name(subject).issuer_name(subject).public_key(key.public_key())
            .serial_number(x509.random_serial_number()).not_valid_before(now - timedelta(days=1)).not_valid_after(now + timedelta(days=1))
            .add_extension(x509.SubjectAlternativeName([x509.DNSName(name), x509.IPAddress(ip_address("127.0.0.1"))]), critical=False)
            .add_extension(x509.BasicConstraints(ca=True, path_length=None), critical=True).sign(key, hashes.SHA256()))
    path = folder / f"{name}.pem"
    path.write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption())
                     + cert.public_bytes(serialization.Encoding.PEM))
    return path


class SmtpServer:
    """`implicit` speaks TLS from the start (port 465); otherwise it offers STARTTLS (port 587)."""
    def __init__(self, pem: Path, *, implicit: bool = True, starttls: bool = True) -> None:
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(pem)
        self.implicit, self.starttls = implicit, starttls
        self.password = "app-password"
        self.replies: dict[str, str] = {}  # command -> a refusal, or "drop" to cut the connection
        self.logins: list[tuple[str, str]] = []
        self.messages: list[tuple[str, str, bytes]] = []
        self.commands: list[str] = []
        self.socket = socket.create_server(("127.0.0.1", 0))
        self.port: int = self.socket.getsockname()[1]
        threading.Thread(target=self._serve, daemon=True).start()

    def close(self) -> None:
        self.socket.close()

    def _serve(self) -> None:
        while True:
            try:
                client, _ = self.socket.accept()
            except OSError:
                return
            try:
                self._talk(client)
            except (OSError, ssl.SSLError):
                pass
            finally:
                client.close()

    def _talk(self, client: socket.socket) -> None:
        secure = self.implicit
        if secure:
            client = self.context.wrap_socket(client, server_side=True)
        client.settimeout(5)
        stream = client.makefile("rwb", buffering=0)

        def say(line: str) -> None:
            stream.write(line.encode() + b"\r\n")
        say("220 ready")
        sender = recipient = ""
        while line := stream.readline():
            text = line.decode().strip()
            verb = text.split(" ")[0].upper()
            self.commands.append(verb)
            if (reply := self.replies.get(verb)) is not None:
                if reply == "drop":
                    client.close()
                    return
                say(reply)
                continue
            if verb == "EHLO":
                say("250-example")
                if not secure and self.starttls:
                    say("250-STARTTLS")
                say("250 AUTH PLAIN")
            elif verb == "STARTTLS":
                say("220 go")
                client = self.context.wrap_socket(client, server_side=True)
                stream, secure = client.makefile("rwb", buffering=0), True
            elif verb == "AUTH":
                _, user, password = b64decode(text.split(" ")[2]).decode().split("\0")
                self.logins.append((user, password))
                say("235 ok" if password == self.password else "535 5.7.8 rejected secret-detail")
            elif verb == "MAIL":
                sender = text
                say("250 ok")
            elif verb == "RCPT":
                recipient = text
                say("250 ok")
            elif verb == "DATA":
                say("354 go")
                body = b""
                while (row := stream.readline()) not in (b".\r\n", b""):
                    body += row
                if self.replies.get("BODY") == "drop":
                    client.close()
                    return
                self.messages.append((sender, recipient, body))
                say(self.replies.get("BODY", "250 queued"))
            elif verb == "QUIT":
                say("221 bye")
                return
            else:
                say("250 ok")

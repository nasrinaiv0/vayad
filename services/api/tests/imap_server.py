"""A small TLS inbox for tests. It listens on this machine only and answers just enough IMAP."""
import re
import socket
import ssl
import threading
from pathlib import Path


class ImapServer:
    def __init__(self, pem: Path) -> None:
        self.context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.context.load_cert_chain(pem)
        self.password = "app-password"
        self.refusal = "NO [AUTHENTICATIONFAILED] rejected secret-detail"
        self.found: list[int] = []
        self.mail: dict[int, tuple[str, bytes]] = {}  # number -> arrival, message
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
                self._talk(self.context.wrap_socket(client, server_side=True))
            except (OSError, ssl.SSLError):
                pass
            finally:
                client.close()

    def _talk(self, client: ssl.SSLSocket) -> None:
        client.settimeout(5)
        stream = client.makefile("rwb", buffering=0)

        def say(line: str) -> None:
            stream.write(line.encode() + b"\r\n")
        say("* OK ready")
        while line := stream.readline():
            tag, _, text = line.decode().strip().partition(" ")
            verb = text.split(" ")[0].upper()
            if verb == "LOGIN":
                good = self.password in text
                self.commands.append("LOGIN")
                say(f"{tag} OK in" if good else f"{tag} {self.refusal}")
                continue
            self.commands.append(text)
            if verb == "CAPABILITY":
                say("* CAPABILITY IMAP4rev1")
            elif verb == "EXAMINE":
                say("* 3 EXISTS")
            elif "SEARCH" in text:
                say("* SEARCH " + " ".join(map(str, self.found)))
            elif "FETCH" in text:
                number = int(text.split(" ")[2])
                arrived, body = self.mail[number]
                if "HEADER.FIELDS" in text:
                    sender = next((row for row in body.split(b"\r\n") if row.lower().startswith(b"from:")), b"")
                    part, name = sender + b"\r\n\r\n", "BODY[HEADER.FIELDS (FROM)]"
                else:
                    limit = re.search(r"<0\.(\d+)>", text)
                    assert limit
                    part, name = body[:int(limit[1])], "BODY[]<0>"
                stream.write(f'* 1 FETCH (UID {number} INTERNALDATE "{arrived}" {name} {{{len(part)}}}\r\n'.encode() + part + b")\r\n")
            elif verb == "LOGOUT":
                say("* BYE")
            say(f"{tag} OK done")
            if verb == "LOGOUT":
                return

"""Keeps the pages that open without an account from using up the database that everyone's saving needs.

Both limits belong to one running copy of the service, and count before a connection to the database is opened. The
address stays in memory for a minute and is never written down. A flood from many places is for the firewall in front.
"""
from collections.abc import Iterator
from ipaddress import IPv6Address, ip_address
from threading import BoundedSemaphore, Lock
from time import monotonic

from fastapi import HTTPException, Request

A_MINUTE = 60  # People on one mobile network often share an address, so this is far more than one person needs.
AT_ONCE = 4
REMEMBERED = 10_000
WAIT = "This page is busy right now. Try again in a minute."


def _address(request: Request) -> str:
    """Vercel writes this header itself and drops what the visitor sent in it. Anywhere else the connection counts."""
    text = request.headers.get("x-vercel-forwarded-for") or (request.client.host if request.client else "")
    try:
        found = ip_address(text.strip())
    except ValueError:
        return "unknown"
    # One home or phone gets a whole block of version 6 addresses.
    return found.exploded[:19] if isinstance(found, IPv6Address) and found.ipv4_mapped is None else str(found)


class Door:
    def __init__(self) -> None:
        self.lock, self.places = Lock(), BoundedSemaphore(AT_ONCE)
        self.started, self.seen = 0.0, dict[str, int]()

    def admits(self, address: str) -> bool:
        with self.lock:
            now = monotonic()
            if now - self.started >= 60 or len(self.seen) >= REMEMBERED:
                self.started, self.seen = now, {}
            self.seen[address] = self.seen.get(address, 0) + 1
            return self.seen[address] <= A_MINUTE


door = Door()


def public_page(request: Request) -> Iterator[None]:
    """For a router whose only key is the secret in a client's link."""
    if not door.admits(_address(request)) or not door.places.acquire(blocking=False):
        raise HTTPException(429, WAIT, headers={"Retry-After": "60"})
    try:
        yield
    finally:
        door.places.release()

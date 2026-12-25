"""The iPhone and iPad app checks a request's size before it sends it. Its limits must be the service's own."""
import asyncio
import re
from pathlib import Path

from starlette.types import Message, Receive, Scope, Send

from services.api.main import BoundedRequests

APPLE = Path(__file__).resolve().parents[3] / "apps/apple"


def accepted(method: str, path: str, size: int) -> bool:
    """Whether the service lets a request of this size through to its routes."""
    reached: list[int] = []

    async def route(scope: Scope, receive: Receive, send: Send) -> None:
        reached.append(len((await receive())["body"]))

    async def receive() -> Message:
        return {"type": "http.request", "body": b" " * size, "more_body": False}

    async def send(message: Message) -> None:
        pass

    scope = {"type": "http", "method": method, "path": path, "headers": [(b"content-type", b"application/json")]}
    asyncio.run(BoundedRequests(route)(scope, receive, send))
    return reached == [size]


def test_the_apps_request_limits_match_the_service() -> None:
    # ServiceRequestTests sends requests of exactly these sizes from the app.
    tests = (APPLE / "VayadTests/ServiceRequestTests.swift").read_text()
    limits = re.findall(r'\(\.(post|put), "(/api/v1/[^"?]+)[^"]*", ([\d_]+)\)', tests)
    named = re.findall(r"static let \w+ = ([\d_]+)", (APPLE / "Vayad/Core/ServiceRequest.swift").read_text())
    assert {size for _, _, size in limits} == set(named)
    for method, path, size in limits:
        assert accepted(method.upper(), path, int(size)), path
        assert not accepted(method.upper(), path, int(size) + 1), path

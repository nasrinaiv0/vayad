"""Local draft calculator. No storage, customer data, tax or issuance."""
import os
import re
from typing import Literal

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from .domain import DraftQuote, QuoteResult, StrictModel, calculate
from .templates import router


class Health(StrictModel):
    status: Literal["ok"]
    mode: Literal["draft-only"]


class BoundedRequests:
    """Enforce byte limit on streaming input and security headers."""
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def secured_send(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers.update({
                    "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff",
                    "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer",
                    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
                })
            await send(message)

        if scope["method"] != "POST":
            await self.app(scope, receive, secured_send)
            return

        content_type = Headers(scope=scope).get("content-type", "")
        if content_type.split(";")[0].strip().lower() != "application/json":
            await JSONResponse({"detail": "JSON required"}, 415)(scope, receive, secured_send)
            return
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > 16384:
                await JSONResponse({"detail": "Request too large"}, 413)(
                    scope, receive, secured_send
                )
                return
            body.extend(chunk)
            if not message.get("more_body", False):
                break
        sent = False

        async def replay() -> Message:
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": bytes(body), "more_body": False}

        await self.app(scope, replay, secured_send)


app = FastAPI(title="Vayad draft API", version="0.1.0", docs_url=None,
              redoc_url=None, openapi_url=None, redirect_slashes=False)
app.add_middleware(BoundedRequests)
allowed_hosts = ["localhost", "127.0.0.1"]
if os.getenv("VERCEL") == "1":
    host_keys = ["VERCEL_URL", "VERCEL_BRANCH_URL"]
    if os.getenv("VERCEL_ENV") == "production":
        allowed_hosts.extend(["vayad.vercel.app", "vayad.nasrinai.com"])
        host_keys.append("VERCEL_PROJECT_PRODUCTION_URL")
    for key in host_keys:
        host = os.getenv(key, "")
        if re.fullmatch(r"[a-z0-9-]+(?:\.[a-z0-9-]+)+", host):
            allowed_hosts.append(host)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)


@app.exception_handler(RequestValidationError)
async def invalid(_request: Request, _exc: RequestValidationError) -> JSONResponse:
    return JSONResponse({"detail": "Invalid draft input"}, 422)


@app.get("/api/v1/health", operation_id="getHealth")
def health() -> Health:
    return Health(status="ok", mode="draft-only")


@app.post("/api/v1/draft/quote", operation_id="quoteDraft")
def quote(draft: DraftQuote) -> QuoteResult:
    return calculate(draft)


app.include_router(router)

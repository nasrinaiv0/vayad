"""Draft calculations, automation previews, verified identity and internal draft scheduling."""
import json
import logging
import os
import re
from time import perf_counter
from typing import Any, Literal
from uuid import uuid4

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.security import HTTPBearer
from pydantic import Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import Headers, MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from . import auth
from .apple_deletion import router as apple_deletion_router
from .assistant import configured as assistant_configured
from .assistant import router as assistant_router
from .assistant_report import router as assistant_report_router
from .automation import RuleDefinition, example_rule, group_collection_rule
from .channels import Way
from .channels.accounts import REPLIES_PATH, message_ways
from .channels.webhooks import MAX_NOTICE_BYTES
from .channels.webhooks import router as message_notices_router
from .client_profiles import CLIENTS_PATH, MAX_CLIENT_REQUEST_BYTES
from .client_profiles import router as client_profiles_router
from .collection_api import router as collection_router
from .collection_decisions import (
    ScenarioFacts,
    SchedulePreview,
    SimulatedStep,
    SimulationRequest,
    forecast,
    simulate_steps,
)
from .deletion_runner import router as deletion_runner_router
from .demo import DemoWorkspace, demo_workspace
from .design_backgrounds import ai_backgrounds_configured
from .design_backgrounds import router as design_backgrounds_router
from .designs import AiSwitches, ai_designs_configured, ai_switches
from .designs import router as designs_router
from .domain import DraftQuote, IsoDate, IsoDateTime, QuoteResult, StrictModel, calculate
from .draft_snapshots import MAX_SNAPSHOT_BYTES
from .follow_up_choice import router as follow_up_choice_router
from .follow_up_runner import router as follow_up_runner_router
from .follow_ups import PATH as FOLLOW_UPS_PATH
from .follow_ups import follow_up_setup
from .follow_ups import router as follow_ups_router
from .group_workflow import group_configured_database_url
from .group_workflow import router as group_workflow_router
from .invoice_email import EMAIL_PATHS, MAX_EMAIL_REQUEST_BYTES, invoice_email_configured
from .invoice_email import router as invoice_email_router
from .invoicing import InvoiceDraftInput, InvoiceTotals, TotalsError, compute_totals
from .mail_connections import configured_providers
from .mail_connections import router as mail_connections_router
from .mailboxes import mailboxes_configured
from .mailboxes import router as mailboxes_router
from .message_channels import router as message_channels_router
from .message_choice import router as message_choice_router
from .message_connections import router as message_connections_router
from .message_plans import MAX_PLAN_REQUEST_BYTES
from .message_plans import PATH as MESSAGE_PLANS_PATH
from .message_plans import router as message_plans_router
from .message_runner import router as message_runner_router
from .payment_portal import configured as portal_configured
from .payment_portal import router as payment_portal_router
from .personal_drafts import (
    DRAFTS_PATH,
    configured_database_url,
    privacy_configured,
    records_router,
    summary_configured,
    summary_router,
)
from .personal_drafts import router as personal_drafts_router
from .personal_invoices import router as personal_invoices_router
from .receivables import router as receivables_router
from .recurring_runtime import router as recurring_runtime_router
from .settings_policy import router as settings_policy_router
from .store_checkout import router as store_checkout_router
from .store_delivery import APPLE_PUSH
from .store_delivery import router as store_delivery_router
from .templates import router


class Health(StrictModel):
    status: Literal["ok"]
    mode: Literal["draft-only"]


API_RESPONSE_HEADERS = {
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; base-uri 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
}
http_log = logging.getLogger("vayad.http")
http_log.setLevel(logging.INFO)


class SecurityHeaders:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        started = perf_counter()
        request_id = uuid4().hex
        scope.setdefault("state", {})["request_id"] = request_id
        response_started = False

        def record(status: int) -> None:
            http_log.info(json.dumps({
                "event": "http.response",
                "request_id": request_id,
                "operation": getattr(scope.get("route"), "operation_id", None),
                "status": status,
                "duration_ms": round((perf_counter() - started) * 1000, 2),
            }, separators=(",", ":")))

        async def secured_send(message: Message) -> None:
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
                headers = MutableHeaders(scope=message)
                headers.update(API_RESPONSE_HEADERS)
                headers["X-Request-ID"] = request_id
                # Only public Git metadata from the runtime. Never echo request headers.
                revision = os.getenv("VERCEL_GIT_COMMIT_SHA", "")
                if re.fullmatch(r"[0-9a-f]{40}", revision):
                    headers["X-Vayad-Revision"] = revision
                record(message["status"])
            await send(message)

        try:
            await self.app(scope, receive, secured_send)
        except Exception:
            if not response_started:
                record(500)
            raise


INVOICE_TOTALS_PATH = "/api/v1/draft/invoice-totals"
DRAFT_PDF_PATH = re.compile(r"/api/v1/templates/VAY-[0-9]{3}/draft[.]pdf")


class BoundedRequests:
    """Bound streaming JSON without trusting the advertised content length."""
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("POST", "PUT"):
            await self.app(scope, receive, send)
            return

        path = scope["path"]
        notice = path.startswith(REPLIES_PATH)  # Twilio signs and sends a form
        content_types = Headers(scope=scope).getlist("content-type")
        if len(content_types) != 1 or content_types[0].split(";")[0].strip().lower() not in (
            ("application/json", "application/x-www-form-urlencoded") if notice else ("application/json",)
        ):
            await JSONResponse({"detail": "JSON required"}, 415)(scope, receive, send)
            return
        limit = (MAX_EMAIL_REQUEST_BYTES if path in EMAIL_PATHS or path == FOLLOW_UPS_PATH else
                 MAX_CLIENT_REQUEST_BYTES if path.startswith(f"{CLIENTS_PATH}/") else
                 MAX_PLAN_REQUEST_BYTES if path == MESSAGE_PLANS_PATH else
                 MAX_NOTICE_BYTES if notice else
                 102400 if path == APPLE_PUSH else
                 MAX_SNAPSHOT_BYTES if path.startswith(f"{DRAFTS_PATH}/")
                 or DRAFT_PDF_PATH.fullmatch(path) else 16_384)
        # A full 100-line calculation can carry 200 Unicode characters per
        # description, in addition to unit labels, rates and canonical prices.
        if scope["method"] == "POST" and path == INVOICE_TOTALS_PATH:
            limit = 128 * 1024
        elif ((scope["method"] == "PUT" and path.startswith(f"{group_workflow_router.prefix}/"))
                or (scope["method"] == "POST" and path == f"{collection_router.prefix}/group-collection/preview")):
            limit = 48 * 1024
        body = bytearray()
        while True:
            message = await receive()
            if message["type"] == "http.disconnect":
                return
            chunk = message.get("body", b"")
            if len(body) + len(chunk) > limit:
                await JSONResponse({"detail": "Request too large"}, 413)(scope, receive, send)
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

        await self.app(scope, replay, send)


app = FastAPI(title="Vayad draft API", version="0.1.0", docs_url=None,
              redoc_url=None, openapi_url=None, redirect_slashes=False)
app.include_router(recurring_runtime_router)
app.include_router(deletion_runner_router)
app.include_router(records_router)
app.include_router(client_profiles_router)
app.include_router(receivables_router)
app.include_router(personal_invoices_router)
app.include_router(message_plans_router)
app.include_router(message_connections_router)
app.include_router(message_channels_router)
app.include_router(message_choice_router)
app.include_router(message_notices_router)
app.include_router(message_runner_router)
app.include_router(collection_router, dependencies=[Depends(auth.require_subscription)])
app.include_router(group_workflow_router, dependencies=[Depends(auth.require_subscription)])
app.include_router(summary_router, dependencies=[Depends(auth.require_subscription)])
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
app.state.jwt_config = auth.VerifierConfig.from_env()
app.state.membership_resolver = auth.SupabaseMembershipResolver.from_env(app.state.jwt_config)


@app.middleware("http")
async def verified_identity(request: Request, call_next):  # type: ignore[no-untyped-def]
    request.state.verified_principal = None
    credentials = request.headers.getlist("authorization")
    workspaces = request.headers.getlist("x-vayad-workspace")
    if len(credentials) == len(workspaces) == 1 and len(credentials[0]) < 8192:
        scheme, _, token = credentials[0].partition(" ")
        if scheme.lower() == "bearer" and token:
            try:
                principal = await run_in_threadpool(
                    auth.verify, token, workspaces[0], request.app.state.jwt_config,
                    request.app.state.membership_resolver)
                if principal and principal.suspended and not (
                    request.method in {"GET", "POST"} and request.url.path == "/api/v1/account/deletion/apple"
                ):
                    return JSONResponse({"detail": "Account scheduled for deletion"}, status_code=423)
                request.state.verified_principal = principal
            except auth.MembershipUnavailable:
                # Public catalogs remain readable without a principal. Session checks
                # must signal an outage without converting it to a logout or Free plan.
                request.state.membership_unavailable = True
    return await call_next(request)


app.add_middleware(BoundedRequests)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=allowed_hosts)
app.add_middleware(SecurityHeaders)


@app.exception_handler(RequestValidationError)
async def invalid(_request: Request, _exc: RequestValidationError) -> JSONResponse:
    return JSONResponse({"detail": "Invalid draft input"}, 422)


@app.exception_handler(500)
async def server_error(request: Request, _exc: Exception) -> JSONResponse:
    headers = dict(API_RESPONSE_HEADERS)
    request_id = getattr(request.state, "request_id", None)
    if request_id is not None:
        headers["X-Request-ID"] = request_id
    return JSONResponse({"detail": "Internal server error"}, 500, headers=headers)


@app.get("/api/v1/health", operation_id="getHealth")
def health() -> Health:
    return Health(status="ok", mode="draft-only")


# Authentication is enforced by the identity middleware and require_session.
# Expose the same contract to generated clients, including the workspace header.
calculation_checks = [Depends(auth.require_session), Depends(HTTPBearer(auto_error=False))]
calculation_contract = {"parameters": [{
    "in": "header", "name": "X-Vayad-Workspace", "required": True, "schema": {"type": "string"},
    "description": "Use personal or the UUID of a workspace you belong to.",
}]}
session_responses: dict[int | str, dict[str, Any]] = {
    401: {"description": "Verified workspace session required"},
    503: {"description": "Session verification temporarily unavailable. Retry without discarding edits."},
}


@app.post("/api/v1/draft/quote", operation_id="quoteDraft", dependencies=calculation_checks,
          openapi_extra=calculation_contract, responses=session_responses)
def quote(draft: DraftQuote) -> QuoteResult:
    return calculate(draft)


@app.post(INVOICE_TOTALS_PATH, operation_id="invoiceTotals", dependencies=calculation_checks,
          openapi_extra=calculation_contract, responses=session_responses)
def invoice_totals(draft: InvoiceDraftInput) -> InvoiceTotals:
    try:
        return compute_totals(draft)
    except TotalsError as exc:
        raise HTTPException(422, str(exc)) from exc


class Capabilities(StrictModel):
    mode: Literal["draft-only"]
    issuance: Literal[False]
    email_live: Literal[False]
    payments_live: Literal[False]
    ai_assistant: bool
    voice_input: Literal[False]
    document_scan: Literal[False]
    verified_identity: bool
    demo_fixtures: bool
    complete_drafts_configured: bool
    draft_privacy_configured: bool
    personal_summary_configured: bool = False
    payment_portal_sandbox: bool = False
    group_collection_sandbox_configured: bool = False
    mail_connections_configured: bool = False
    # Premium invoice designs, from the verified plan (VerifiedPrincipal.premium). False without one.
    premium_designs: bool = False
    # AI designs can be requested. Each request still needs the person's own choice (DesignBrief.use_ai).
    ai_designs_configured: bool = False
    # Page backgrounds can be requested (POST /api/v1/designs/background, premium plans only).
    ai_backgrounds_configured: bool = False
    # A signed-in Premium account can email a draft to a client. Never automatic: each send is confirmed.
    invoice_email_configured: bool = False
    # A person can connect their own mailbox and email a draft from it, with or without the setting above.
    mailboxes_configured: bool = False
    # A person can accept reading for a connected mailbox and have Vayad send approved reminders from it.
    follow_ups_configured: bool = False
    # The apps a business can connect so that reminders go out by themselves. Empty while they are switched off.
    message_apps: list[Way] = Field(default_factory=list)


class SettingsProvider(StrictModel):
    id: Literal["gmail", "outlook", "paymongo", "maya"]
    kind: Literal["email", "payment"]
    connection_available: bool = False


class AiSetup(StrictModel):
    """What the server is set up to run, before the owner's own switches."""
    designs: bool
    help: bool
    backgrounds: bool


class SettingsStatus(StrictModel):
    capabilities: Capabilities
    ai_setup: AiSetup
    automation_mode: Literal["preview-only"]
    providers: list[SettingsProvider]


def _ai_setup(verified_identity: bool) -> AiSetup:
    return AiSetup(designs=verified_identity and ai_designs_configured(), help=verified_identity and assistant_configured(),
                   backgrounds=verified_identity and ai_backgrounds_configured())


def _premium(request: Request) -> bool:
    """Only a verified principal's plan unlocks premium designs; anonymous callers never do."""
    user = auth.principal(request)
    return bool(user and user.premium)


@app.get("/api/v1/capabilities", operation_id="getCapabilities",
         responses=session_responses)
def capabilities(request: Request) -> Capabilities:
    """Report deployment availability; premium_designs reflects the caller's verified plan, if any."""
    # An anonymous health check has no plan. Never turn a failed membership lookup
    # for a supplied session into a successful Free response.
    if "authorization" in request.headers or "x-vayad-workspace" in request.headers:
        auth.require_session(request, auth.principal(request))
    return _deployment_capabilities(request)


def _deployment_capabilities(request: Request) -> Capabilities:
    verified_identity = (request.app.state.jwt_config is not None
                         and request.app.state.membership_resolver is not None)
    setup = _ai_setup(verified_identity)
    switches = ai_switches() if any(setup.model_dump().values()) else AiSwitches()
    return Capabilities(mode="draft-only", issuance=False, email_live=False, payments_live=False,
                        ai_assistant=setup.help and switches.help, voice_input=False, document_scan=False,
                        verified_identity=verified_identity, demo_fixtures=auth.demo_enabled(request),
                        complete_drafts_configured=verified_identity and bool(configured_database_url()),
                        draft_privacy_configured=verified_identity and privacy_configured(),
                        personal_summary_configured=verified_identity and summary_configured(),
                        payment_portal_sandbox=verified_identity and portal_configured() is not None,
                        group_collection_sandbox_configured=verified_identity and bool(group_configured_database_url()),
                        mail_connections_configured=verified_identity and bool(configured_providers()),
                        ai_designs_configured=setup.designs and switches.designs,
                        ai_backgrounds_configured=setup.backgrounds and switches.backgrounds,
                        invoice_email_configured=verified_identity and invoice_email_configured(),
                        mailboxes_configured=verified_identity and mailboxes_configured(),
                        follow_ups_configured=verified_identity and follow_up_setup() is not None,
                        message_apps=message_ways() if verified_identity else [],
                        premium_designs=_premium(request))


@app.get("/api/v1/settings/status", operation_id="getSettingsStatus")
def settings_status(request: Request) -> SettingsStatus:
    """Report deployment availability. Account connection records are private."""
    availability = _deployment_capabilities(request)
    mail = configured_providers() if availability.mail_connections_configured else frozenset()
    return SettingsStatus(
        capabilities=availability,
        ai_setup=_ai_setup(availability.verified_identity),
        automation_mode="preview-only",
        providers=[
            SettingsProvider(id="gmail", kind="email", connection_available="gmail" in mail),
            SettingsProvider(id="outlook", kind="email", connection_available="outlook" in mail),
            SettingsProvider(id="paymongo", kind="payment"),
            SettingsProvider(id="maya", kind="payment"),
        ],
    )


class SchedulePreviewRequest(StrictModel):
    rule: RuleDefinition
    issue_date: IsoDate
    due_date: IsoDate
    approved_at: IsoDateTime
    facts: ScenarioFacts | None = None


@app.post("/api/v1/automation/preview", operation_id="previewSchedule",
         dependencies=[Depends(auth.require_preview)])
def preview_schedule(body: SchedulePreviewRequest) -> SchedulePreview:
    try:
        return forecast(body.rule, body.issue_date, body.due_date, body.approved_at, body.facts)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@app.post("/api/v1/automation/simulate", operation_id="simulateRule",
         dependencies=[Depends(auth.require_preview)])
def simulate(body: SimulationRequest) -> list[SimulatedStep]:
    """Dry run with synthetic facts. Sends nothing and stores nothing."""
    return simulate_steps(body.rule, body.facts)


@app.get("/api/v1/automation/example-rule", operation_id="exampleRule",
         dependencies=[Depends(auth.require_preview)])
def get_example_rule() -> RuleDefinition:
    return example_rule()


@app.get("/api/v1/automation/group-collection/template", operation_id="groupCollectionTemplate",
         dependencies=[Depends(auth.require_preview)])
def get_group_collection_template() -> RuleDefinition:
    return group_collection_rule()


@app.get("/api/v1/demo/workspace", operation_id="demoWorkspace", dependencies=[Depends(auth.require_fixture)])
def get_demo_workspace() -> DemoWorkspace:
    return demo_workspace()


app.include_router(router)
app.include_router(designs_router)
app.include_router(design_backgrounds_router)
app.include_router(assistant_router, dependencies=[Depends(auth.require_subscription)])
app.include_router(assistant_report_router)
app.include_router(invoice_email_router, dependencies=[Depends(auth.require_subscription)])
app.include_router(settings_policy_router)
app.include_router(personal_drafts_router)
app.include_router(apple_deletion_router)
app.include_router(store_checkout_router)
app.include_router(store_delivery_router)
app.include_router(payment_portal_router)
app.include_router(mail_connections_router)
app.include_router(mailboxes_router)
app.include_router(follow_ups_router)
app.include_router(follow_up_runner_router)
app.include_router(follow_up_choice_router)

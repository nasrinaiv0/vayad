"""Invoicing arithmetic, message safety, OAuth state binding, JWT verification, endpoints."""
from __future__ import annotations

import json
import time
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from jwt.algorithms import ECAlgorithm
from pydantic import ValidationError

from services.api import auth
from services.api.automation import example_rule
from services.api.invoicing import (
    InvoiceDraftInput,
    IssuedInvoice,
    TotalsError,
    compute_totals,
    is_overdue,
    issue,
    payment_status,
    to_minor,
)
from services.api.mail import (
    GMAIL_SCOPES,
    FakeEmailProvider,
    GmailAdapter,
    OAuthProviderConfig,
    OAuthStateStore,
    Permanent,
    compose,
    render_text,
    validate_template,
)
from services.api.main import app
from services.api.payments import portal_url, qr_matrix

NOW = datetime(2027, 1, 10, 2, tzinfo=UTC)


def draft(**kw: object) -> InvoiceDraftInput:
    base: dict[str, object] = {"currency": "PHP", "items": [
        {"description": "Consulting", "quantity": "8", "unit": "hr", "unit_price": "1500",
         "discount_percent": "10", "tax_percent": "12"},
        {"description": "Café setup — Ñandú", "quantity": "0.333", "unit_price": "0.10"}]}
    base.update(kw)
    return InvoiceDraftInput.model_validate(base)


def test_line_rounding_discount_and_tax() -> None:
    t = compute_totals(draft())
    assert t.lines[0].model_dump() == {"gross": "12000.00", "discount": "1200.00",
                                       "net": "10800.00", "tax": "1296.00", "total": "12096.00"}
    assert t.lines[1].gross == "0.03"  # 0.0333 -> half-up at cent
    assert (t.subtotal, t.discount_total, t.tax_total, t.total) == \
        ("12000.03", "1200.00", "1296.00", "12096.03")


def test_zero_decimal_currency_and_bounds() -> None:
    jpy = draft(currency="JPY", items=[{"description": "Item", "quantity": "3", "unit_price": "333",
                                        "tax_percent": "10"}])
    assert compute_totals(jpy).total == "1099"  # 999 + 99.9 -> 100
    with pytest.raises(TotalsError):
        compute_totals(draft(currency="JPY", items=[{"description": "x", "quantity": "1",
                                                     "unit_price": "1.50"}]))
    with pytest.raises(TotalsError):
        compute_totals(draft(items=[{"description": "x", "quantity": "999999",
                                     "unit_price": "999999999"}] * 3))
    for bad in ({"quantity": "0"}, {"quantity": "-1"}, {"unit_price": "1e3"},
                {"discount_percent": "101"}, {"description": "bad\x00"}, {"description": ""}):
        with pytest.raises(ValidationError):
            draft(items=[{"description": "ok", "quantity": "1", "unit_price": "1", **bad}])
    with pytest.raises(TotalsError):
        compute_totals(draft(issue_date="2027-01-10", due_date="2027-01-01"))


def test_issuance_snapshot_is_canonical_and_statuses_derived() -> None:
    d = draft(issue_date="2027-01-06", due_date="2027-01-20")
    def make(x: InvoiceDraftInput) -> IssuedInvoice:
        return issue(invoice_id="i1", workspace_id="w1", client_id="c1", prefix="INV",
                     sequence=48, draft=x, issued_at=NOW, seller={"name": "Horizon"},
                     customer={"name": "Atlas"})
    a, b = make(d), make(d)
    assert a.number == "INV-0048" and a.snapshot_sha256 == b.snapshot_sha256
    assert a.total_minor == to_minor(Decimal("12096.03"), "PHP") == 1209603
    with pytest.raises(TotalsError):
        make(draft())
    assert payment_status(100, 0) == "unpaid" and payment_status(100, 40) == "partially_paid"
    assert payment_status(100, 100) == "paid" and payment_status(100, 120) == "overpaid"
    assert is_overdue(lifecycle="issued", due_date=date(2027, 1, 20), outstanding_minor=1,
                      today=date(2027, 1, 21))
    assert not is_overdue(lifecycle="void", due_date=date(2027, 1, 20), outstanding_minor=1,
                          today=date(2027, 1, 21))


def test_message_injection_and_placeholders() -> None:
    with pytest.raises(ValueError):
        validate_template("Hi {{password}}")
    assert render_text("{{client_name}} owes {{amount_due}}", {"client_name": "A",
                                                               "amount_due": "₱1"}) == "A owes ₱1"
    values = {"client_name": "Atlas", "invoice_number": "INV-1\r\nBcc: x@evil.example",
              "amount_due": "₱1", "due_date": "20 Jan", "business_name": "H",
              "business_email": "b@h.example", "business_phone": "+63 2 8000 0000",
              "payment_link": "https://pay.vayad.example/pay/t"}
    with pytest.raises(ValueError):
        compose(action="send_invoice", sender="b@h.example", recipient="a@a.example",
                values=values, include_email=True, include_phone=True, include_link=True,
                idempotency_key="k")
    with pytest.raises(ValueError):
        compose(action="send_invoice", sender="b@h.example", recipient="a@a.example\nBcc:x@y.z",
                values={**values, "invoice_number": "1"}, include_email=True,
                include_phone=False, include_link=True, idempotency_key="k")
    m = compose(action="send_invoice", sender="b@h.example", recipient="a@a.example",
                values={**values, "invoice_number": "INV-1", "payment_link": "javascript:x"},
                include_email=True, include_phone=False, include_link=True, idempotency_key="k")
    assert "javascript" not in m.text and "+63" not in m.text and "b@h.example" in m.text
    assert b"Bcc" not in m.mime("Horizon")


def test_live_provider_adapters_fail_closed() -> None:
    class Boom:
        def post(self, *a: object, **k: object) -> tuple[int, dict[str, str], bytes]:
            raise AssertionError("network must not be called")

        def access_token(self, ref: str, *, provider: str, sender: str) -> str:
            raise AssertionError("vault must not be called")
    adapter = GmailAdapter(Boom(), Boom())
    m = compose(action="send_reminder", sender="b@h.example", recipient="a@a.example",
                values={"client_name": "A", "invoice_number": "1", "amount_due": "1",
                        "due_date": "d", "business_name": "H"}, include_email=False,
                include_phone=False, include_link=False, idempotency_key="k")
    assert isinstance(adapter.send(m, "ref"), Permanent)
    assert FakeEmailProvider().send(m, "ref").__class__.__name__ == "Accepted"


def test_oauth_state_is_bound_single_use_and_expiring() -> None:
    cfg = OAuthProviderConfig("gmail", "https://accounts.example/auth", "https://t.example",
                              GMAIL_SCOPES, "client", "https://app.vayad.example/oauth/callback")
    store = OAuthStateStore(secret=b"s" * 32)
    allow = frozenset({cfg.redirect_uri})
    start = store.begin(cfg, actor="u1", workspace_id="w1", now=NOW, redirect_allowlist=allow)
    assert "code_challenge_method=S256" in start.url and "gmail.send" in start.url
    assert "readonly" not in start.url and "mail.google.com" not in start.url
    with pytest.raises(PermissionError):
        store.complete(start.state, actor="attacker", workspace_id="w1", provider="gmail", now=NOW)
    with pytest.raises(PermissionError):  # consumed even after a failed attempt
        store.complete(start.state, actor="u1", workspace_id="w1", provider="gmail", now=NOW)
    s2 = store.begin(cfg, actor="u1", workspace_id="w1", now=NOW, redirect_allowlist=allow)
    with pytest.raises(PermissionError):
        store.complete(s2.state, actor="u1", workspace_id="w1", provider="gmail",
                       now=NOW + timedelta(minutes=11))
    s3 = store.begin(cfg, actor="u1", workspace_id="w1", now=NOW, redirect_allowlist=allow)
    assert len(store.complete(s3.state, actor="u1", workspace_id="w1", provider="gmail",
                              now=NOW)) > 40
    with pytest.raises(ValueError):
        store.begin(cfg, actor="u1", workspace_id="w1", now=NOW, redirect_allowlist=frozenset())


USER_ID = "a0000000-0000-4000-8000-000000000001"
SESSION_ID = "a0000000-0000-4000-8000-000000000002"
REVOKED_SESSION_ID = "a0000000-0000-4000-8000-000000000003"
MFA_SESSION_ID = "a0000000-0000-4000-8000-000000000004"
WORKSPACE_ID = "a0000000-0000-4000-8000-000000000005"
OTHER_WORKSPACE_ID = "a0000000-0000-4000-8000-000000000006"


class Resolver:
    def resolve(self, token: str, workspace: str) -> auth.Role | None:
        claims = jwt.decode(token, options={"verify_signature": False})
        if claims["sub"] != USER_ID or workspace != WORKSPACE_ID:
            return None
        if claims["session_id"] == SESSION_ID or (
            claims["session_id"] == MFA_SESSION_ID and claims["aal"] == "aal2"
        ):
            return "owner"
        return None


def _keys() -> tuple[ec.EllipticCurvePrivateKey, auth.VerifierConfig]:
    private = ec.generate_private_key(ec.SECP256R1())
    jwk = json.loads(ECAlgorithm.to_jwk(private.public_key()))
    jwk.update(kid="k1", alg="ES256", use="sig")
    cfg = auth.VerifierConfig("https://fixture.supabase.co/auth/v1", "authenticated",
                              auth.load_jwks(json.dumps({"keys": [jwk]})))
    return private, cfg


def token(private: ec.EllipticCurvePrivateKey, **over: object) -> str:
    claims: dict[str, object] = {"sub": USER_ID, "aud": "authenticated",
                                 "iss": "https://fixture.supabase.co/auth/v1",
                                 "iat": int(time.time()), "exp": int(time.time()) + 300,
                                 "session_id": SESSION_ID, "role": "authenticated", "aal": "aal1",
                                 "is_anonymous": False}
    claims.update(over)
    return jwt.encode(claims, private, algorithm="ES256", headers={"kid": "k1"})


def test_jwt_verifier_rejects_every_unsafe_case() -> None:
    private, cfg = _keys()
    r = Resolver()
    ok = auth.verify(token(private), WORKSPACE_ID, cfg, r)
    assert ok is not None and (ok.subject, ok.workspace, ok.role) == (USER_ID, WORKSPACE_ID, "owner")
    assert auth.verify(token(private), WORKSPACE_ID, None, r) is None
    assert auth.verify(token(private), WORKSPACE_ID, cfg, None) is None
    assert auth.verify(token(private), OTHER_WORKSPACE_ID, cfg, r) is None
    assert auth.verify(token(private, session_id=REVOKED_SESSION_ID), WORKSPACE_ID, cfg, r) is None
    assert auth.verify(token(private, session_id=MFA_SESSION_ID), WORKSPACE_ID, cfg, r) is None
    mfa_token = token(private, session_id=MFA_SESSION_ID, aal="aal2")
    assert auth.verify(mfa_token, WORKSPACE_ID, cfg, r) is not None
    assert auth.verify(token(private, exp=int(time.time()) - 1), WORKSPACE_ID, cfg, r) is None
    assert auth.verify(token(private, aud="anon"), WORKSPACE_ID, cfg, r) is None
    assert auth.verify(token(private, iss="https://evil.example"), WORKSPACE_ID, cfg, r) is None
    other = ec.generate_private_key(ec.SECP256R1())
    assert auth.verify(token(other), WORKSPACE_ID, cfg, r) is None
    hs = jwt.encode({"sub": "user-1"}, "secret", algorithm="HS256", headers={"kid": "k1"})
    assert auth.verify(hs, WORKSPACE_ID, cfg, r) is None
    unsigned = jwt.encode({"sub": "user-1"}, None, algorithm="none", headers={"kid": "k1"})  # type: ignore[arg-type]
    assert auth.verify(unsigned, WORKSPACE_ID, cfg, r) is None
    with pytest.raises(ValueError):
        auth.load_jwks(json.dumps({"keys": [{"kty": "oct", "k": "abc", "kid": "x"}]}))


def test_http_identity_populates_principal_only_when_verified() -> None:
    private, cfg = _keys()
    client = TestClient(app, base_url="http://localhost")
    headers = {"Authorization": "Bearer " + token(private), "X-Vayad-Workspace": WORKSPACE_ID}
    assert not any(t["can_apply"] for t in client.get("/api/v1/templates",
                                                      headers=headers).json()["templates"])
    app.state.jwt_config, app.state.membership_resolver = cfg, Resolver()
    try:
        catalog = client.get("/api/v1/templates", headers=headers).json()["templates"]
        free = next(t for t in catalog if t["tier"] == "free")
        assert free["can_apply"] is True
        bad = {**headers, "X-Vayad-Workspace": OTHER_WORKSPACE_ID}
        assert not any(t["can_apply"] for t in client.get("/api/v1/templates",
                                                          headers=bad).json()["templates"])
    finally:
        app.state.jwt_config, app.state.membership_resolver = None, None


def test_endpoints_preview_simulate_capabilities_and_demo_gate(
        monkeypatch: pytest.MonkeyPatch) -> None:
    client = TestClient(app, base_url="http://localhost")
    monkeypatch.setitem(app.dependency_overrides, auth.principal,
                        lambda: auth.VerifiedPrincipal(USER_ID, WORKSPACE_ID, True))
    rule = client.get("/api/v1/automation/example-rule").json()
    body = {"rule": rule, "issue_date": "2027-01-06", "due_date": "2027-01-20",
            "approved_at": "2027-01-10T10:00:00+08:00"}
    preview = client.post("/api/v1/automation/preview", json=body)
    assert preview.status_code == 200
    assert preview.json()["occurrences"][0]["local"] == "2027-01-17T09:00:00+08:00"
    rule_bad = {**rule, "timezone": "Nowhere/Land"}
    assert client.post("/api/v1/automation/preview", json={**body, "rule": rule_bad}
                       ).status_code == 422
    facts = {"payment_status": "paid", "outstanding_minor": 0, "overdue": False,
             "days_past_due": 0}
    sim = client.post("/api/v1/automation/simulate", json={"rule": rule, "facts": facts}).json()
    assert not any(s["action"].startswith("send_") for s in sim)
    assert sim[-1]["action"] == "request_review"
    facts = {**facts, "payment_status": "unpaid", "outstanding_minor": 10}
    sim = client.post("/api/v1/automation/simulate", json={"rule": rule, "facts": facts}).json()
    assert sim[0]["action"] == "send_invoice" and sim[0]["blocked_by_safety"] is None
    caps = client.get("/api/v1/capabilities").json()
    assert caps["email_live"] is False and caps["issuance"] is False
    monkeypatch.delenv("VAYAD_DEMO_FIXTURES", raising=False)
    assert client.get("/api/v1/demo/workspace").status_code == 404
    monkeypatch.setenv("VAYAD_DEMO_FIXTURES", "1")
    monkeypatch.setenv("VERCEL_ENV", "production")
    assert client.get("/api/v1/demo/workspace").status_code == 404
    monkeypatch.delenv("VERCEL_ENV")
    demo = client.get("/api/v1/demo/workspace").json()
    assert demo["label"] == "Fictional sample data"
    php = demo["totals"][0]
    assert php["invoiced_minor"] == php["collected_minor"] + php["outstanding_minor"]
    totals = client.post("/api/v1/draft/invoice-totals", json=draft().model_dump(mode="json"))
    assert totals.json()["total"] == "12096.03"
    assert example_rule().digest() == client.post("/api/v1/automation/preview",
                                                  json=body).json()["digest"]


def test_portal_url_and_qr_are_safe() -> None:
    assert portal_url("https://pay.vayad.example", "tok") == "https://pay.vayad.example/pay/tok"
    assert portal_url("https://pay.vayad.example:9443/", "tok") == "https://pay.vayad.example:9443/pay/tok"
    for bad in ("http://pay.example", "https://pay.example/x", "javascript:alert(1)",
                "https://user@pay.example", "https://pay.example#fragment", "https://pay.example:70000"):
        with pytest.raises(ValueError):
            portal_url(bad, "tok")
    with pytest.raises(ValueError):
        portal_url("https://pay.vayad.example", "other/path")
    m = qr_matrix("https://pay.vayad.example/pay/" + "a" * 43)
    assert len(m) == len(m[0]) >= 21
    with pytest.raises(ValueError):
        qr_matrix("http://insecure.example")

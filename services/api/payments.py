"""Payment portal links, QR, signed provider events and ledger reconciliation.

Invariants:
* A portal link is an opaque 256-bit capability; only its SHA-256 is stored.
* GET on the portal never creates or mutates payments.
* Only signature-verified provider events (or owner-recorded payments with an audit actor)
  change the ledger. Redirects, QR scans, screenshots and emails are never evidence.
* A provider event or payment id is unique only within one provider and merchant, and takes
  effect at most once. A refund that has not taken effect is never reported as a duplicate.
* Amounts are integer minor units; currencies are never mixed.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any, Literal, Protocol, cast
from urllib.parse import urlsplit

import segno

from .automation import missed_run
from .invoicing import payment_status
from .provider_json import provider_object
from .store import Assignment, Certainty, Invoice, State, Store

PORTAL_TTL = timedelta(days=60)
SIGNATURE_TOLERANCE = timedelta(minutes=5)
MAX_EVENT_BYTES = 65536
SIGNATURE = re.compile(r"[0-9a-f]{64}")
TIMESTAMP = re.compile(r"[0-9]{1,12}")  # ASCII digits only; ~year 33658 at most
PORTAL_ORIGIN = re.compile(r"https://[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*(?::[0-9]{1,5})?/?")
PORTAL_PATH_TOKEN = re.compile(r"[A-Za-z0-9_-]{1,64}")
MAX_QR_URL_LENGTH = 300
MAX_LEDGER_MINOR = 2**63 - 1


# ---- Portal capability links --------------------------------------------------------------

def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def portal_url(base: str, token: str) -> str:
    if not PORTAL_ORIGIN.fullmatch(base) or not PORTAL_PATH_TOKEN.fullmatch(token):
        raise ValueError("Portal requires an HTTPS origin and a path-safe token")
    parts = urlsplit(base)
    if parts.port == 0:
        raise ValueError("Invalid portal port")
    return f"https://{parts.netloc}/pay/{token}"


def create_portal_link(store: Store, *, workspace_id: str, invoice_id: str, now: datetime,
                       actor: str) -> str:
    token = secrets.token_urlsafe(32)
    with store.transaction() as s:
        _require_owner(s, workspace_id, actor)
        invoice = s.invoices[invoice_id]
        if invoice.workspace_id != workspace_id or invoice.lifecycle != "issued":
            raise PermissionError("Invoice is not issued in this workspace")
        s.portal_links[token_hash(token)] = {
            "workspace_id": workspace_id, "invoice_id": invoice_id, "created_at": now,
            "expires_at": now + PORTAL_TTL, "revoked_at": None}
        store.audit(s, workspace_id=workspace_id, actor=actor, action="portal_link.create",
                    at=now, detail={"invoice_id": invoice_id})
    return token


def revoke_portal_links(s: State, invoice_id: str, now: datetime) -> None:
    for link in s.portal_links.values():
        if link["invoice_id"] == invoice_id and link["revoked_at"] is None:
            link["revoked_at"] = now


@dataclass(frozen=True)
class PortalView:
    """Minimal client-facing data: no notes, no other invoices, no internal ids."""
    business_name: str
    business_email: str
    business_phone: str
    invoice_number: str
    currency: str
    total_minor: int
    paid_minor: int
    outstanding_minor: int
    due_date: str
    status: str
    pending_verification: bool


def resolve_portal(store: Store, token: str, now: datetime) -> PortalView | None:
    if not 40 <= len(token) <= 64:
        return None
    s = store.read()
    link = s.portal_links.get(token_hash(token))
    if not link or link["revoked_at"] is not None or now >= link["expires_at"]:
        return None
    inv = s.invoices[link["invoice_id"]]
    ws = s.workspaces[inv.workspace_id]
    paid = paid_minor(s, inv.id)
    pending = any(p["invoice_id"] == inv.id and p["status"] == "pending_review"
                  for p in s.proofs.values())
    return PortalView(ws.name, ws.owner_email, ws.owner_phone, inv.number, inv.currency,
                      inv.total_minor, paid, max(inv.total_minor - paid, 0),
                      inv.due_date.isoformat(),
                      "void" if inv.lifecycle == "void" else payment_status(inv.total_minor, paid),
                      pending)


def qr_matrix(url: str) -> list[list[bool]]:
    """Module matrix for client-side SVG rendering (no data: URLs needed under CSP)."""
    if not url.startswith("https://") or len(url) > MAX_QR_URL_LENGTH:
        raise ValueError("QR payload must be a bounded https URL")
    code = segno.make_qr(url, error="m")
    return [[bool(cell) for cell in row] for row in code.matrix]


# ---- Provider events -----------------------------------------------------------------------

EventType = Literal["payment.pending", "payment.paid", "payment.failed", "payment.refunded",
                    "payment.disputed", "payment.dispute_closed"]


@dataclass(frozen=True)
class ProviderEvent:
    provider: str
    event_id: str
    type: EventType
    payment_id: str
    portal_reference: str  # token hash of the portal link the checkout was created from
    amount_minor: int
    currency: str
    occurred_at: datetime
    merchant_id: str
    checkout_id: str | None = None
    checkout_reference: str | None = None
    # The provider's own ID for a refund. One refund can arrive under several event IDs.
    refund_id: str | None = None


class SignatureError(Exception):
    pass


class PaymentProvider(Protocol):
    name: str

    def verify(self, headers: dict[str, str], body: bytes, now: datetime) -> ProviderEvent: ...


def _parse_event(provider: str, body: bytes) -> ProviderEvent:
    try:
        data = provider_object(body)
    except ValueError:
        raise SignatureError("Malformed event") from None
    allowed = {"payment.pending", "payment.paid", "payment.failed", "payment.refunded",
               "payment.disputed", "payment.dispute_closed"}
    kind = data.get("type")
    amount = data.get("amount_minor")
    if not isinstance(kind, str) or kind not in allowed or type(amount) is not int or not (
        0 <= amount <= MAX_LEDGER_MINOR
    ):
        raise SignatureError("Unsupported event")
    fields = ("id", "payment_id", "reference", "currency", "occurred_at", "merchant_id")
    if not all(isinstance(data.get(k), str) and 0 < len(data[k]) <= 128 for k in fields):
        raise SignatureError("Malformed event")
    try:
        occurred = datetime.fromisoformat(data["occurred_at"])
    except ValueError as exc:
        raise SignatureError("Invalid event time") from exc
    if occurred.tzinfo is None:
        raise SignatureError("Event time must include an offset")
    refund_id = data.get("refund_id")
    if "refund_id" in data and not (isinstance(refund_id, str) and 0 < len(refund_id) <= 128):
        raise SignatureError("Malformed event")
    return ProviderEvent(provider, data["id"], cast(EventType, kind), data["payment_id"], data["reference"],
                         amount, data["currency"], occurred, data["merchant_id"], refund_id=refund_id)


class HmacSignedProvider:
    """Sandbox/fake provider: ``Vayad-Signature: t=<unix>,v1=<hex hmac_sha256(t.body)>``.

    Accepts multiple secrets so a secret can be rotated without dropping events.
    """

    def __init__(self, name: str, secrets_: list[bytes], header: str = "vayad-signature") -> None:
        if not secrets_ or any(len(x) < 32 for x in secrets_):
            raise ValueError("Webhook secrets must be at least 32 bytes")
        self.name, self._secrets, self._header = name, secrets_, header

    def sign(self, body: bytes, at: datetime, secret: bytes | None = None) -> str:
        t = str(int(at.timestamp()))
        mac = hmac.new(secret or self._secrets[0], t.encode() + b"." + body, hashlib.sha256)
        return f"t={t},v1={mac.hexdigest()}"

    def verify(self, headers: dict[str, str], body: bytes, now: datetime) -> ProviderEvent:
        if len(body) > MAX_EVENT_BYTES:
            raise SignatureError("Event too large")
        values = [v for k, v in headers.items() if k.lower() == self._header]
        if len(values) != 1 or len(values[0]) > 256:
            raise SignatureError("Invalid signature header")
        parts = [part.strip().partition("=") for part in values[0].split(",")]
        if len(parts) != 2 or {name for name, _, _ in parts} != {"t", "v1"}:
            raise SignatureError("Invalid signature fields")
        fields = {name: value for name, _, value in parts}
        t, sig = fields["t"], fields["v1"]
        # Malformed input is a signature failure (401), never an unhandled error (500).
        if not TIMESTAMP.fullmatch(t) or not SIGNATURE.fullmatch(sig):
            raise SignatureError("Missing signature")
        try:
            signed_at = datetime.fromtimestamp(int(t), tz=now.tzinfo)
        except (OverflowError, OSError, ValueError) as exc:
            raise SignatureError("Invalid signature timestamp") from exc
        if abs(now - signed_at) > SIGNATURE_TOLERANCE:
            raise SignatureError("Stale signature")
        payload = t.encode() + b"." + body
        if not any(hmac.compare_digest(hmac.new(k, payload, hashlib.sha256).hexdigest(), sig)
                   for k in self._secrets):
            raise SignatureError("Invalid signature")
        return _parse_event(self.name, body)


# ---- Ledger and reconciliation ---------------------------------------------------------------

class Note(Protocol):
    """Record one provider event in the client's activity."""

    def __call__(self, kind: str, summary: str, certainty: Certainty = ...,
                 amount_minor: int = ...) -> None: ...


Outcome = Literal["applied", "duplicate", "rejected", "review", "recorded"]


def payment_key(provider: str, merchant_id: str, payment_id: str) -> str:
    """Identify a payment the way the SQL settlement does. JSON keeps the parts unambiguous."""
    return json.dumps([provider, merchant_id, payment_id])


def paid_minor(s: State, invoice_id: str) -> int:
    return sum(a["amount_minor"] for a in s.allocations if a["invoice_id"] == invoice_id)


def _cancel_collection(s: State, invoice_id: str, reason: str) -> int:
    """Cancel not-yet-dispatched jobs. In-flight dispatches cannot be recalled."""
    count = 0
    for job in s.jobs.values():
        if job.invoice_id == invoice_id and job.state in ("scheduled", "retry_scheduled", "leased"):
            if job.action == "send_acknowledgment":
                continue
            job.state, job.reason, job.lease_owner, job.lease_until = "cancelled", reason, None, None
            count += 1
    for a in s.assignments.values():
        if a.invoice_id == invoice_id and a.status in ("active", "paused"):
            a.status, a.stop_reason = "completed" if reason == "paid" else "stopped", reason
    return count


def _fingerprint(*facts: object) -> str:
    return hashlib.sha256(json.dumps(facts, separators=(",", ":")).encode()).hexdigest()


def _event_replay(store: Store, s: State, previous: dict[str, Any], event_key: str,
                  fingerprint: str, now: datetime) -> Outcome:
    if previous.get("fingerprint") == fingerprint:
        return _refund_replay(s, previous)
    # Tie a conflict only to the original trusted workspace. Keep its evidence immutable.
    if workspace := previous.get("workspace_id"):
        detail = {"event_key": event_key, "fingerprint": fingerprint}
        if not any(a["action"] == "payment.replay_conflict" and a["detail"] == detail
                   and a["workspace_id"] == workspace for a in s.audit):
            store.audit(s, workspace_id=workspace, actor="provider", action="payment.replay_conflict",
                        at=now, detail=detail)
    return "review"


def reconcile(store: Store, event: ProviderEvent, *, merchants: dict[str, str],
              now: datetime) -> Outcome:
    """Apply one verified event atomically. ``merchants`` maps workspace -> merchant id."""
    with store.transaction() as s:
        key = (event.provider, event.merchant_id, event.event_id)
        # Inquiries can have a newer updated-at time on retry. Compare the financial
        # facts, independent of JSON formatting, delivery time or signature rotation.
        fingerprint = _fingerprint(event.type, event.payment_id, event.portal_reference,
                                   event.amount_minor, event.currency, event.checkout_id,
                                   event.checkout_reference, event.refund_id)
        if previous := s.payment_events.get(key):
            return _event_replay(store, s, previous, _fingerprint(*key), fingerprint, now)
        pid = payment_key(event.provider, event.merchant_id, event.payment_id)
        link = s.portal_links.get(event.portal_reference)
        inv = s.invoices.get(link["invoice_id"]) if link else None
        entry: dict[str, Any] = {"type": event.type, "received_at": now, "outcome": "rejected"}
        entry["fingerprint"] = fingerprint
        s.payment_events[key] = entry
        if link is None or inv is None:
            return "rejected"
        ws_id = inv.workspace_id
        client = s.clients[inv.client_id]
        if merchants.get(ws_id) != event.merchant_id:
            entry["outcome"] = "rejected"
            store.audit(s, workspace_id=ws_id, actor="provider", action="payment.wrong_merchant",
                        at=now, detail={"event_id": event.event_id})
            return "rejected"

        entry["workspace_id"] = ws_id
        payment = s.payments.get(pid)
        if payment is not None and payment["invoice_id"] != inv.id:
            store.audit(s, workspace_id=ws_id, actor="provider", action="payment.invoice_mismatch",
                        at=now, detail={"event_id": event.event_id})
            return "rejected"

        repeated: Outcome | None = None
        if event.type == "payment.refunded":
            refund = Refund(pid, inv.id, event.amount_minor, event.currency)
            refund_key = payment_key(event.provider, event.merchant_id, event.refund_id) \
                if event.refund_id else None
            first = _first_report(s, refund_key)
            entry["refund_key"] = refund_key
            if first is None:
                entry["refund"], entry["waiting"] = refund, True
            else:
                entry["conflict"] = first["refund"] != refund
                repeated = _refund_replay(s, entry)

        def note(kind: str, summary: str, certainty: Certainty = "verified",
                 amount_minor: int = event.amount_minor) -> None:
            store.record(s, workspace_id=ws_id, client_id=client.id, invoice_id=inv.id, at=now,
                         kind=kind, summary=summary, source="provider", certainty=certainty,
                         data={"payment_id": event.payment_id, "amount_minor": amount_minor,
                               "currency": event.currency})

        if repeated:
            entry["outcome"] = repeated
            if entry["conflict"]:
                note("payment.review", "Refund details changed after the first report; review",
                     "provider_reported")
            return repeated

        if event.currency != inv.currency:
            entry["outcome"] = "review"
            note("payment.review", f"Payment in {event.currency} needs review", "provider_reported")
            return "review"

        if event.type in ("payment.pending", "payment.failed") and payment and (
            event.type == "payment.pending" or payment["status"] != "pending"
        ):
            # A stale attempt notification must not reopen a hold or mislead the timeline.
            entry["outcome"] = "duplicate"
            return "duplicate"
        if event.type == "payment.pending":
            s.payments[pid] = {"invoice_id": inv.id, "status": "pending",
                               "amount_minor": event.amount_minor}
            entry["outcome"] = "recorded"
            note("payment.pending", "Payment pending provider confirmation", "provider_reported")
            return "recorded"
        if event.type == "payment.failed":
            s.payments[pid] = {"invoice_id": inv.id, "status": "failed",
                               "amount_minor": event.amount_minor}
            entry["outcome"] = "recorded"
            note("payment.failed", "Payment attempt failed", "provider_reported")
            return "recorded"
        if event.type == "payment.paid":
            checkout = payment_key(event.provider, event.merchant_id, event.checkout_id) \
                if event.checkout_id is not None else None
            if payment and payment["status"] in ("paid", "refunded"):
                if (payment["amount_minor"] != event.amount_minor
                        or payment.get("checkout") != checkout
                        or payment.get("checkout_reference") != event.checkout_reference):
                    entry["outcome"] = "review"
                    note("payment.review", "Payment details changed after settlement",
                         "provider_reported")
                    return "review"
                entry["outcome"] = "duplicate"  # same payment, different event id
                return "duplicate"
            if checkout and any(p.get("checkout") == checkout for p in s.payments.values()):
                entry["outcome"] = "review"
                note("payment.review", "Another charge was reported for a settled checkout",
                     "provider_reported")
                return "review"
            if event.amount_minor <= 0:
                entry["outcome"] = "review"
                return "review"
            if inv.lifecycle != "issued":
                entry["outcome"] = "review"
                note("payment.review", f"Payment for a {inv.lifecycle} invoice needs review",
                     "provider_reported")
                return "review"
            outstanding = inv.total_minor - paid_minor(s, inv.id)
            applied = min(event.amount_minor, max(outstanding, 0))
            excess = event.amount_minor - applied
            s.payments[pid] = {"invoice_id": inv.id, "status": "paid",
                               "amount_minor": event.amount_minor, "checkout": checkout,
                               "checkout_reference": event.checkout_reference}
            if applied:
                s.allocations.append({"invoice_id": inv.id, "payment_id": pid,
                                      "amount_minor": applied, "kind": "payment", "at": now})
            new_paid = paid_minor(s, inv.id)
            status = payment_status(inv.total_minor, new_paid)
            note("payment.verified", f"Verified payment applied ({status.replace('_', ' ')})")
            if excess:
                s.allocations.append({"invoice_id": inv.id, "payment_id": pid,
                                      "amount_minor": 0, "kind": "credit", "excess_minor": excess,
                                      "at": now})
                note("payment.overpaid", "Overpayment held as credit for owner review")
            if new_paid >= inv.total_minor:
                cancelled = _cancel_collection(s, inv.id, "paid")
                revoke_portal_links(s, inv.id, now)
                note("automation.stopped", f"Collection stopped: paid in full; {cancelled} "
                     "pending reminders canceled")
            # Refunds can arrive first. Apply them now, as if they had arrived in order.
            refunded = _apply_waiting_refunds(s, pid, inv, now, note)
            entry["outcome"] = "review" if excess or refunded else "applied"
            return "review" if excess or refunded else "applied"
        if event.type == "payment.refunded":
            if not payment or payment["status"] != "paid":
                entry["outcome"] = "review"
                note("payment.review", "Refund for an unknown payment needs review",
                     "provider_reported")
                return "review"
            entry["waiting"] = not _apply_refund(s, entry["refund"], now, note)
            entry["outcome"] = "review"
            return "review"
        if event.type == "payment.disputed":
            inv.disputed = True
            _pause_for_review(s, inv.id, "dispute")
            note("payment.disputed", "Payment disputed; reminders paused for review")
            entry["outcome"] = "review"
            return "review"
        # dispute_closed: keep paused; owner decides to resume.
        note("payment.dispute_closed", "Dispute closed; owner review required to resume")
        entry["outcome"] = "review"
        return "review"


@dataclass(frozen=True)
class Refund:
    """What the provider reported. ``waiting`` on its event is True until the ledger reflects it."""
    payment_key: str
    invoice_id: str
    amount_minor: int
    currency: str


def _first_report(s: State, refund_key: str | None) -> dict[str, Any] | None:
    """The event that introduced this refund. Without a refund ID, every event is its own refund."""
    if refund_key is None:
        return None
    return next((e for e in s.payment_events.values()
                 if e.get("refund_key") == refund_key and "refund" in e), None)


def _refund_replay(s: State, entry: dict[str, Any]) -> Outcome:
    """Answer a repeated event. Unsettled or conflicting refunds stay in review."""
    first = _first_report(s, entry.get("refund_key")) or entry
    return "review" if entry.get("conflict") or first.get("waiting") else "duplicate"


def _apply_refund(s: State, refund: Refund, now: datetime, note: Note) -> bool:
    """Reverse one refund, or leave it for review when the payment cannot cover it."""
    # Refund the unapplied excess (held credit) first, then reverse applied money.
    # A refund row records the credit it consumed in ``excess_minor``.
    mine = [a for a in s.allocations if a["payment_id"] == refund.payment_key]
    applied = sum(a["amount_minor"] for a in mine)
    credit = sum(a.get("excess_minor", 0) for a in mine if a["kind"] == "credit") - \
        sum(a.get("excess_minor", 0) for a in mine if a["kind"] == "refund")
    from_credit = min(refund.amount_minor, max(credit, 0))
    reverse = min(refund.amount_minor - from_credit, applied)
    if refund.amount_minor <= 0 or from_credit + reverse < refund.amount_minor:
        note("payment.review", "Refund exceeds what this payment still holds; review",
             "provider_reported", refund.amount_minor)
        return False
    s.allocations.append({"invoice_id": refund.invoice_id, "payment_id": refund.payment_key,
                          "amount_minor": -reverse, "kind": "refund",
                          "excess_minor": from_credit, "at": now})
    fully = reverse == applied and from_credit == credit
    s.payments[refund.payment_key]["status"] = "refunded" if fully else "paid"
    # Policy: never restart dunning automatically after a reversal.
    note("payment.refunded", "Refund recorded; collection not restarted automatically",
         "verified", refund.amount_minor)
    return True


def _apply_waiting_refunds(s: State, pid: str, inv: Invoice, now: datetime, note: Note) -> bool:
    """Settle refunds that arrived before this payment. True when any were waiting."""
    waiting = [entry for entry in s.payment_events.values()
               if entry.get("waiting") and (refund := entry["refund"])
               and (refund.payment_key, refund.invoice_id, refund.currency)
               == (pid, inv.id, inv.currency)]
    for entry in waiting:
        entry["waiting"] = not _apply_refund(s, entry["refund"], now, note)
    return bool(waiting)


def can_replace_hold(a: Assignment) -> bool:
    """Reviewing a proof ends its hold, so a hold that needs an explicit resume replaces it."""
    return a.status == "active" or (a.status, a.stop_reason) == ("paused", "proof_pending")


def _pause_for_review(s: State, invoice_id: str, reason: str) -> None:
    for a in s.assignments.values():
        if a.invoice_id == invoice_id and can_replace_hold(a):
            a.status, a.stop_reason = "paused", reason


def review_due(s: State, a: Assignment) -> str:
    """Why this workflow may not resume yet; empty when nothing is due. Mirrors the
    dispute, payment, proof and connection checks in ``control_collection_assignment``."""
    if s.invoices[a.invoice_id].disputed:
        return "dispute"
    if any(p["invoice_id"] == a.invoice_id and p["status"] == "pending_review"
           for p in s.proofs.values()):
        return "proof_pending"
    if any(p["invoice_id"] == a.invoice_id and p["status"] == "pending"
           for p in s.payments.values()):
        return "payment pending"
    if s.connections[a.connection_id].status != "connected":
        return "connection unavailable"
    return ""


def _release_proof_hold(s: State, invoice_id: str, now: datetime) -> None:
    """End the hold a reviewed proof caused, unless something else still needs the owner."""
    for a in s.assignments.values():
        if a.invoice_id == invoice_id and (a.status, a.stop_reason) == ("paused", "proof_pending"):
            if due := review_due(s, a):
                a.stop_reason = due
            else:
                resume_workflow(s, a, now)


def _require_owner(s: State, workspace_id: str, actor: str) -> None:
    if not any(m.workspace_id == workspace_id and m.user_id == actor and
               m.role in ("owner", "admin") for m in s.memberships):
        raise PermissionError("Not authorized for this workspace")


def resume_workflow(s: State, a: Assignment, now: datetime) -> None:
    """Reactivate a paused workflow. Steps missed by more than the rule's grace are skipped;
    the rest were held while paused and run on the next claim."""
    rule = s.rule_versions[a.rule_version_id]["rule"]
    a.status, a.stop_reason = "active", ""
    for job in s.jobs.values():
        if (job.assignment_id == a.id and job.state == "scheduled"
                and missed_run(job.run_at, now, rule.policy)):
            job.state, job.reason = "skipped", "missed while paused"


def reject_proof(store: Store, proof_id: str, *, actor: str, now: datetime) -> None:
    """Owner rejects client-submitted proof; reminders resume if nothing else is pending."""
    with store.transaction() as s:
        proof = s.proofs[proof_id]
        inv = s.invoices[proof["invoice_id"]]
        _require_owner(s, inv.workspace_id, actor)
        if proof["status"] != "pending_review":
            raise ValueError("Proof already reviewed")
        proof["status"] = "rejected"
        store.audit(s, workspace_id=inv.workspace_id, actor=actor, action="payment.proof_rejected",
                    at=now, detail={"proof_id": proof_id})
        store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id,
                     invoice_id=inv.id, at=now, kind="payment.proof_rejected",
                     summary="Owner rejected the submitted payment proof", source="owner",
                     certainty="owner_recorded", actor=actor)
        _release_proof_hold(s, inv.id, now)


def clear_dispute(store: Store, invoice_id: str, *, actor: str, now: datetime) -> None:
    """Owner closes a dispute. The workflow stays paused until the owner resumes it."""
    with store.transaction() as s:
        inv = s.invoices[invoice_id]
        _require_owner(s, inv.workspace_id, actor)
        if not inv.disputed:
            raise ValueError("Invoice is not disputed")
        inv.disputed = False
        store.audit(s, workspace_id=inv.workspace_id, actor=actor, action="invoice.dispute_cleared",
                    at=now, detail={"invoice_id": invoice_id})
        store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id,
                     invoice_id=inv.id, at=now, kind="payment.dispute_cleared",
                     summary="Owner cleared the dispute; resume reminders when ready",
                     source="owner", certainty="owner_recorded", actor=actor)


def submit_proof(store: Store, token: str, *, note_text: str, now: datetime) -> str:
    """Client-submitted proof is untrusted: recorded as pending owner review only."""
    if len(note_text) > 500 or any(ord(c) < 32 and c not in "\n\t" for c in note_text):
        raise ValueError("Invalid proof note")
    with store.transaction() as s:
        link = s.portal_links.get(token_hash(token))
        if not link or link["revoked_at"] is not None or now >= link["expires_at"]:
            raise PermissionError("Link unavailable")
        inv = s.invoices[link["invoice_id"]]
        proof_id = secrets.token_hex(8)
        s.proofs[proof_id] = {"invoice_id": inv.id, "status": "pending_review", "note": note_text,
                              "at": now}
        _pause_for_review(s, inv.id, "proof_pending")
        store.record(s, workspace_id=inv.workspace_id, client_id=inv.client_id,
                     invoice_id=inv.id, at=now, kind="payment.proof_submitted",
                     summary="Client submitted payment proof (unverified, pending review)",
                     source="client_portal", certainty="unverified")
    return proof_id


def record_owner_payment(store: Store, *, workspace_id: str, invoice_id: str, amount_minor: int,
                         reference: str, actor: str, now: datetime,
                         proof_id: str | None = None) -> None:
    """Owner-verified offline payment (e.g. bank transfer they confirmed). Audited.

    ``proof_id`` names the one submitted proof this payment confirms. Every other proof stays
    in review, whatever the amount."""
    if type(amount_minor) is not int or not 0 < amount_minor <= MAX_LEDGER_MINOR or not (
        1 <= len(reference) <= 64
    ):
        raise ValueError("Invalid payment record")
    with store.transaction() as s:
        _require_owner(s, workspace_id, actor)
        inv = s.invoices[invoice_id]
        if inv.workspace_id != workspace_id or inv.lifecycle != "issued":
            raise PermissionError("Invoice not in workspace")
        pid = payment_key("owner", workspace_id, reference)
        if pid in s.payments:
            raise ValueError("Payment reference already recorded")
        proof = s.proofs.get(proof_id) if proof_id is not None else None
        if proof_id is not None and (
                proof is None or (proof["invoice_id"], proof["status"]) != (inv.id, "pending_review")):
            raise ValueError("This proof is not waiting for review on this invoice")
        outstanding = max(inv.total_minor - paid_minor(s, inv.id), 0)
        applied = min(amount_minor, outstanding)
        s.payments[pid] = {"invoice_id": inv.id, "status": "paid", "amount_minor": amount_minor}
        if applied:
            s.allocations.append({"invoice_id": inv.id, "payment_id": pid, "amount_minor": applied,
                                  "kind": "payment", "at": now})
        excess = amount_minor - applied
        if excess:
            s.allocations.append({"invoice_id": inv.id, "payment_id": pid, "amount_minor": 0,
                                  "kind": "credit", "excess_minor": excess, "at": now})
        if proof is not None:
            proof["status"] = "accepted"
        store.audit(s, workspace_id=workspace_id, actor=actor, action="payment.owner_recorded",
                    at=now, detail={"invoice_id": inv.id, "amount_minor": amount_minor,
                                    "held_credit_minor": excess, "proof_id": proof_id})
        store.record(s, workspace_id=workspace_id, client_id=inv.client_id, invoice_id=inv.id,
                     at=now, kind="payment.owner_recorded",
                     summary="Payment recorded by owner", source="owner",
                     certainty="owner_recorded", actor=actor)
        if paid_minor(s, inv.id) >= inv.total_minor:
            _cancel_collection(s, inv.id, "paid")
            revoke_portal_links(s, inv.id, now)
        else:
            _release_proof_hold(s, inv.id, now)

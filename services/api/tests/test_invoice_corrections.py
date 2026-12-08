from datetime import UTC, datetime
from unittest.mock import MagicMock
from uuid import UUID

import pytest
from pydantic import ValidationError

from services.api.auth import Role, VerifiedPrincipal
from services.api.invoice_repository import InvoiceCorrection, correct_invoice

WORKSPACE = UUID("98000000-0000-4000-8000-000000000001")
INVOICE = UUID("98000000-0000-4000-8000-000000000003")
CORRECTION = UUID("98000000-0000-4000-8000-000000000005")
OWNER = "91000000-0000-4000-8000-000000000001"
SESSION = "92000000-0000-4000-8000-000000000001"


def test_correction_requires_exact_positive_minor_units_for_credits() -> None:
    for amount in (None, 0, -1, True, "100"):
        with pytest.raises(ValidationError):
            InvoiceCorrection.model_validate({
                "id": CORRECTION, "kind": "credit", "currency": "PHP",
                "reason": "pricing", "credit_minor": amount,
            })
    with pytest.raises(ValidationError):
        InvoiceCorrection(id=CORRECTION, kind="void", currency="PHP", reason="duplicate", credit_minor=1)


def test_correction_uses_the_verified_workspace_session() -> None:
    db = MagicMock()
    request = InvoiceCorrection(id=CORRECTION, kind="credit", currency="PHP", reason="pricing", credit_minor=20)
    rejected: tuple[tuple[str, Role], ...] = ((str(WORKSPACE), "admin"), (f"personal:{OWNER}", "owner"))
    for scope, role in rejected:
        principal = VerifiedPrincipal(subject=OWNER, workspace=scope, premium=False,
                                      role=role, session_id=SESSION, assurance="aal1")
        with pytest.raises(PermissionError):
            correct_invoice(db, invoice_id=INVOICE, workspace_id=WORKSPACE, principal=principal, correction=request)
    db.execute.assert_not_called()

    now = datetime.now(UTC)
    db.execute.return_value.fetchone.return_value = (20, 80, now)
    principal = VerifiedPrincipal(subject=OWNER, workspace=str(WORKSPACE), premium=False,
                                  role="owner", session_id=SESSION, assurance="aal1")
    recorded = correct_invoice(db, invoice_id=INVOICE, workspace_id=WORKSPACE, principal=principal, correction=request)
    assert (recorded.reduction_minor, recorded.outstanding_after_minor, recorded.recorded_at) == (20, 80, now)
    assert db.execute.call_args.args[1] == (
        WORKSPACE, INVOICE, UUID(OWNER), UUID(SESSION), "aal1", CORRECTION, "credit", "PHP", 20, "pricing",
    )

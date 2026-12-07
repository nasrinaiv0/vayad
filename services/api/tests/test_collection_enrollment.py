import json
from datetime import date
from unittest.mock import MagicMock
from uuid import UUID

import pytest

from services.api.auth import VerifiedPrincipal
from services.api.automation import example_rule, schedule
from services.api.collection_enrollment import approve_collection_rule, enroll_collection
from services.api.engine import money_text

from .fixtures import manila

WORKSPACE = UUID("98400000-0000-4000-8000-000000000001")
INVOICE = UUID("98400000-0000-4000-8000-000000000002")
CONNECTION = UUID("98400000-0000-4000-8000-000000000003")
ASSIGNMENT = UUID("98400000-0000-4000-8000-000000000004")
RULE_ID = "rv_0123456789abcdefabcdef12"
APPROVED = manila(2027, 1, 10)
ISSUE = date(2027, 1, 6)
DUE = date(2027, 1, 20)
PRINCIPAL = VerifiedPrincipal(
    subject="91000000-0000-4000-8000-000000000001", workspace=str(WORKSPACE),
    premium=False, role="owner", session_id="92000000-0000-4000-8000-000000000001", assurance="aal1",
)


def test_durable_enrollment_uses_the_same_approved_schedule_as_the_simulator() -> None:
    db = MagicMock()
    definition = example_rule()
    db.execute.return_value.fetchone.side_effect = [
        (RULE_ID,), (definition.model_dump_json(by_alias=True), definition.digest(), APPROVED, ISSUE, DUE), (5,),
    ]
    rule_id = approve_collection_rule(db, principal=PRINCIPAL, workspace_id=WORKSPACE, definition=definition)
    assert enroll_collection(db, principal=PRINCIPAL, workspace_id=WORKSPACE, invoice_id=INVOICE,
                             rule_id=rule_id, connection_id=CONNECTION, assignment_id=ASSIGNMENT) == 5
    args = db.execute.call_args.args[1]
    assert args[-2] == ASSIGNMENT
    jobs = json.loads(args[-1])
    assert jobs == [{"step_index": occurrence.step_index, "run_at": occurrence.utc, "local_intent": occurrence.local}
                    for occurrence in schedule(definition, issue_date=ISSUE, due_date=DUE, approved_at=APPROVED)]


def test_unavailable_enrollment_does_not_write_jobs() -> None:
    db = MagicMock()
    db.execute.return_value.fetchone.return_value = None
    with pytest.raises(PermissionError):
        enroll_collection(db, principal=PRINCIPAL, workspace_id=WORKSPACE, invoice_id=INVOICE,
                          rule_id=RULE_ID, connection_id=CONNECTION, assignment_id=ASSIGNMENT)
    assert db.execute.call_count == 3


def test_collection_money_text_uses_exact_currency_precision() -> None:
    assert money_text(9_223_372_036_854_775_807, "USD") == "$92,233,720,368,547,758.07"
    assert money_text(12345, "KWD") == "KWD 12.345"

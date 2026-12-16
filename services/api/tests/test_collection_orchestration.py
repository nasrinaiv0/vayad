"""A scheduling preview must agree with the worker and never issue or dispatch anything."""

from dataclasses import replace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from services.api import auth
from services.api.automation import (
    Clause,
    Compare,
    RuleDefinition,
    example_rule,
    group_collection_rule,
)
from services.api.collection_worker import decide, open_item
from services.api.main import app

from .fixtures import build, manila
from .test_collection_worker import input_for

UNPAID = {"payment_status": "unpaid", "outstanding_minor": 7400, "overdue": False, "days_past_due": 0}
DATES = {"issue_date": "2027-01-01", "due_date": "2027-01-20", "approved_at": "2027-01-01T04:00:00Z"}


@pytest.fixture()
def client(monkeypatch: pytest.MonkeyPatch) -> TestClient:
    monkeypatch.setitem(app.dependency_overrides, auth.principal,
                        lambda: auth.VerifiedPrincipal("workspace-user", "personal:workspace-user", True))
    return TestClient(app, base_url="http://localhost")


def preview(client: TestClient, rule: RuleDefinition, **facts: object) -> dict[str, Any]:
    result = client.post("/api/v1/automation/preview", json={
        "rule": rule.model_dump(mode="json", by_alias=True), "facts": {**UNPAID, **facts}, **DATES,
    })
    assert result.status_code == 200, result.text
    data: dict[str, Any] = result.json()
    assert data["digest"] == rule.digest()
    return data


def test_sends_accumulate_and_a_stop_prevents_every_later_action(client: TestClient) -> None:
    rule = group_collection_rule()
    rule = rule.model_copy(update={"policy": rule.policy.model_copy(update={"max_sends": 2})})
    rule.steps[2] = rule.steps[2].model_copy(update={"clauses": [], "otherwise": "stop"})
    sim = client.post("/api/v1/automation/simulate", json={
        "rule": rule.model_dump(mode="json"), "facts": {**UNPAID, "sends_so_far": 1},
    }).json()
    assert sim[0]["blocked_by_safety"] is None
    assert sim[1]["blocked_by_safety"] == "send limit reached"
    assert sim[2]["action"] == "stop"
    assert sim[3]["action"] == "stop" and sim[3]["branch"] == "stopped"
    assert sim[3]["profile_checkpoint"] is None


def test_schedule_and_decisions_share_chronology_local_dates_and_running_count(client: TestClient) -> None:
    rule = group_collection_rule()
    rule.steps[1].clauses[:] = [Clause(when=Compare(fact="sends_so_far", op="gte", value=1), then="notify_owner")]
    rule.steps[2].clauses[:] = [Clause(when=Compare(fact="days_past_due", op="gte", value=7), then="send_reminder")]
    rule.steps.reverse()
    data = preview(client, rule)
    rows = data["simulation"]
    assert [s["step_index"] for s in rows] == [o["step_index"] for o in data["occurrences"]] == [3, 2, 1, 0]
    assert [s["action"] for s in rows] == ["send_invoice", "notify_owner", "send_reminder", "send_final_notice"]
    assert [s["profile_checkpoint"] for s in rows] == [None, None, 7, 30]
    assert all(s["path"] == "outstanding" for s in rows)


@pytest.mark.parametrize(("facts", "path"), [
    ({"payment_status": "paid", "outstanding_minor": 0}, "paid"),
    ({"payment_status": "overpaid", "outstanding_minor": 0}, "paid"),
    ({"payment_pending": True}, "review"), ({"proof_pending": True}, "review"),
    ({"reply_observed": True}, "review"), ({"disputed": True}, "review"),
    ({"extension_requested": True}, "review"),
])
def test_payment_or_response_suppresses_outbound_and_no_reply_observations(
    client: TestClient, facts: dict[str, object], path: str,
) -> None:
    rule = group_collection_rule()
    for i, step in enumerate(rule.steps):
        rule.steps[i] = step.model_copy(update={"clauses": [], "otherwise": "send_reminder"})
    rows = preview(client, rule, **facts)["simulation"]
    assert all(item["blocked_by_safety"] and item["path"] == path for item in rows)
    assert not any(item["profile_checkpoint"] for item in rows)


@pytest.mark.parametrize("flag", ["payment_pending", "proof_pending", "reply_observed", "disputed"])
def test_custom_rules_cannot_override_a_recorded_response(client: TestClient, flag: str) -> None:
    rule = example_rule()
    step = rule.steps[0]
    step = step.model_copy(update={"clauses": [], "otherwise": "send_invoice"})
    rule = rule.model_copy(update={"steps": [step]})
    outcome = client.post("/api/v1/automation/simulate", json={
        "rule": rule.model_dump(mode="json"), "facts": {**UNPAID, flag: True},
    }).json()
    assert outcome[0]["blocked_by_safety"]
    w = build(rule)
    with w.store.transaction() as state:
        if flag == "payment_pending":
            state.payments["pending"] = {"invoice_id": "inv_48", "status": "pending"}
        elif flag == "proof_pending":
            state.proofs["proof"] = {"invoice_id": "inv_48", "status": "pending_review"}
        elif flag == "reply_observed":
            w.store.record(state, workspace_id="ws_horizon", client_id="cl_atlas", invoice_id="inv_48",
                           kind="reply.observed", summary="Response received", at=manila(2027, 1, 16),
                           source="system", certainty="observed")
        else:
            state.invoices["inv_48"] = replace(state.invoices["inv_48"], disputed=True)
    w.engine.run_due("response", manila(2027, 1, 17, 9))
    assert not w.mail.sent
    step = step.model_copy(update={"schedule": step.schedule.model_copy(update={"offset_days": 0})})
    rule = rule.model_copy(update={"timezone": "UTC", "steps": [step]})
    job = input_for(rule, recipient_valid=True, **{flag: True})
    assert open_item(job)
    assert decide(job) == ("request_review", "else")


def test_partial_payment_is_still_outstanding_and_limit_is_applied(client: TestClient) -> None:
    rule = group_collection_rule()
    rule = rule.model_copy(update={"policy": rule.policy.model_copy(update={"max_sends": 1})})
    rows = preview(client, rule, payment_status="partially_paid", outstanding_minor=1250)["simulation"]
    assert rows[0]["path"] == "outstanding" and rows[0]["blocked_by_safety"] is None
    assert [r["blocked_by_safety"] for r in rows[1:]] == ["send limit reached"] * 3
    assert [r["profile_checkpoint"] for r in rows] == [None, None, 7, 30]


def test_plain_schedule_contract_and_out_of_range_dates(client: TestClient) -> None:
    body = {"rule": group_collection_rule().model_dump(mode="json"), **DATES}
    response = client.post("/api/v1/automation/preview", json=body)
    assert response.status_code == 200 and set(response.json()) == {"digest", "occurrences"}
    for dates in ({"due_date": "9999-12-31"}, {"issue_date": "0001-01-01", "due_date": "0001-01-01"}):
        response = client.post("/api/v1/automation/preview", json={**body, **dates})
        assert response.status_code == 422

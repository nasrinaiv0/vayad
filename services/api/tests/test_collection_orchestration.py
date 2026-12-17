"""A scheduling preview must agree with the worker and never issue or dispatch anything."""

from dataclasses import replace
from datetime import date, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from services.api import auth
from services.api.automation import (
    Clause,
    Compare,
    Policy,
    QuietHours,
    RuleDefinition,
    example_rule,
    group_collection_rule,
    schedule,
)
from services.api.collection_worker import decide, open_item
from services.api.main import app

from .fixtures import build, manila
from .test_collection_worker import NOW, input_for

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


def test_quiet_hours_cannot_cover_an_entire_day() -> None:
    with pytest.raises(ValueError, match="different"):
        QuietHours(start="08:00", end="08:00")


@pytest.mark.parametrize(("zone", "day", "time", "policy", "expected"), [
    ("Asia/Tehran", date(2010, 3, 20), "00:30", Policy(business_days_only=True),
     "2010-03-22T01:00:00+04:30"),
    ("America/New_York", date(2027, 3, 14), "00:30",
     Policy(quiet_hours=QuietHours(start="21:00", end="02:30")), "2027-03-14T03:00:00-04:00"),
])
def test_all_policy_moves_resolve_local_time_again(
    zone: str, day: date, time: str, policy: Policy, expected: str,
) -> None:
    rule = group_collection_rule(zone)
    step = rule.steps[1]
    step = step.model_copy(update={"schedule": step.schedule.model_copy(update={"local_time": time})})
    rule = rule.model_copy(update={"steps": [step], "policy": policy})
    item, = schedule(rule, issue_date=day, due_date=day, approved_at=NOW)
    assert item.local == expected
    assert "gap" in item.note
    assert datetime.fromisoformat(item.utc) == datetime.fromisoformat(item.local)


def test_scheduler_validates_dates_for_every_caller() -> None:
    rule = group_collection_rule("UTC")
    for issue, due, approval in [
        (NOW.date(), NOW.date() - timedelta(days=1), NOW),
        (NOW.date(), NOW.date(), NOW.replace(tzinfo=None)),
        (NOW.date(), date.max, NOW), (date.min, date.min, NOW),
    ]:
        with pytest.raises(ValueError):
            schedule(rule, issue_date=issue, due_date=due, approved_at=approval)


def test_early_claim_or_a_changed_run_time_is_never_a_valid_decision() -> None:
    rule = group_collection_rule("UTC")
    assert decide(input_for(rule, step_index=1, at=NOW - timedelta(seconds=1))) == ("stale_schedule", "")
    assert decide(input_for(rule, step_index=1, run_at=NOW + timedelta(hours=1))) == ("stale_schedule", "")


def test_reminder_title_must_not_set_the_job_action() -> None:
    rule = example_rule()
    rule.steps[0] = rule.steps[0].model_copy(update={"name": "send_acknowledgment"})
    w = build(rule)
    assert w.engine.run_due("worker", manila(2027, 1, 17, 9)) == ["provider_accepted"]
    assert w.store.state.assignments[w.assignment].sends == 1


def test_lease_expires_even_when_no_other_worker_reclaims_it() -> None:
    w = build()
    start = manila(2027, 1, 17, 9)
    job_id, = w.engine.claim("first", start)
    later = start + timedelta(minutes=6)
    assert w.engine.run(job_id, "first", later) == "not-owner"
    assert w.mail.calls == 0
    assert w.engine.run_due("second", later) == ["provider_accepted"]
    assert w.mail.calls == 1


def test_a_missed_window_is_not_an_instruction_to_send_immediately() -> None:
    w = build()
    late = manila(2027, 1, 17, 16)
    assert w.engine.run_due("worker", late) == ["skipped"]
    assert w.mail.calls == 0
    assert w.engine.run_due("worker", manila(2027, 1, 19, 9)) == ["provider_accepted"]
    assert w.mail.calls == 1


@pytest.mark.parametrize("first", ["send_invoice", "stop"])
def test_expired_preview_steps_cannot_spend_the_send_limit_or_stop_future_steps(
    client: TestClient, first: str,
) -> None:
    rule = example_rule()
    steps = [step.model_copy(update={"clauses": [], "otherwise": action})
             for step, action in zip(rule.steps[:2], (first, "send_due_notice"), strict=True)]
    rule = rule.model_copy(update={"steps": steps, "policy": Policy(max_sends=1)})
    result = client.post("/api/v1/automation/preview", json={
        "rule": rule.model_dump(mode="json", by_alias=True), "facts": UNPAID, **DATES,
        "approved_at": "2027-01-19T00:00:00Z",
    })
    assert result.status_code == 200, result.text
    rows = result.json()["simulation"]
    assert rows[0]["blocked_by_safety"] == "missed run"
    assert rows[1]["action"] == "send_due_notice" and rows[1]["blocked_by_safety"] is None


@pytest.mark.parametrize("fact", ["recipient_valid", "connection_healthy"])
def test_no_missed_response_recorded_for_an_unreachable_client(fact: str) -> None:
    rule = group_collection_rule()
    w = build(rule)
    with w.store.transaction() as state:
        if fact == "recipient_valid":
            state.clients["cl_atlas"] = replace(state.clients["cl_atlas"], opted_out=True)
        else:
            connection = state.assignments[w.assignment].connection_id
            state.connections[connection] = replace(state.connections[connection], status="revoked")
    w.engine.run_due("late", manila(2027, 1, 27, 9))
    assert not [event for event in w.store.state.activity if event.kind == "collection.no_response"]
    assert open_item(input_for(rule, **{fact: False}))
    assert not open_item(input_for(rule, recipient_valid=None))

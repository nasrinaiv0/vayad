"""An extended plan keeps the client safe, and never changes what was approved before."""
import json
from dataclasses import replace
from datetime import UTC, date, datetime
from typing import Any, Literal, get_args
from unittest.mock import MagicMock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from services.api import auth, collection_api, message_plans
from services.api.automation import (
    SEND_ACTIONS,
    Action,
    Clause,
    IsTrue,
    Policy,
    QuietHours,
    RuleDefinition,
    Schedule,
    Step,
    example_rule,
    group_collection_rule,
    lead_days,
    validate_group_schedule,
)
from services.api.channels import Channel, channel_ready
from services.api.collection_decisions import ScenarioFacts, forecast
from services.api.collection_history import CollectionHistoryEntry
from services.api.collection_plan import plan_problems
from services.api.collection_worker import decide
from services.api.main import app

from .fixtures import OWNER, build, manila
from .test_collection_worker import NOW, input_for
from .test_group_workflow import PATH, SCOPE, WORKFLOW, client_with_claims, sandbox_database

FACTS = ScenarioFacts(payment_status="unpaid", outstanding_minor=7400, overdue=False, days_past_due=0)
OTHER_APPS = [channel for channel in get_args(Channel) if channel != "email"]


def step(offset: int, action: Action = "send_reminder", at: str = "09:00", *, anchor: Literal["due_date", "issue_date"] = "due_date",
         channel: Channel = "email", clauses: list[Clause] | None = None, name: str = "") -> Step:
    checkpoint: Literal[7, 30] | None = 7 if offset == 7 else 30 if offset == 30 else None
    return Step(name=name or f"Day {offset}", schedule=Schedule(anchor=anchor, offset_days=offset, local_time=at),
                clauses=clauses or [], otherwise=action, channel=channel,
                profile_checkpoint=checkpoint if anchor == "due_date" else None)


def plan(*steps: Step, policy: Policy | None = None) -> RuleDefinition:
    return RuleDefinition(name="Extended", timezone="Asia/Manila", steps=list(steps), policy=policy or Policy(max_sends=10))


def found(rule: RuleDefinition) -> list[tuple[int | None, str]]:
    return [(problem.step_index, problem.message.split(".")[0]) for problem in plan_problems(rule)]


# ---- Nothing that was approved changes ---------------------------------------------------------

def test_email_is_left_out_so_every_approved_rule_keeps_its_bytes() -> None:
    assert group_collection_rule().digest() == "0c48ca8d15bef73309fc08fb25b71139fe2d6fc2fa1591e40f7b2f1c7efbfbfb"
    assert example_rule().digest() == "013085a302e01002ca9e72fefe43ab4251d4cc8e5706f766d64e59b808377802"
    for rule in (group_collection_rule(), example_rule()):
        saved = rule.model_dump_json(by_alias=True)
        assert "channel" not in saved
        assert RuleDefinition.model_validate_json(saved).model_dump_json(by_alias=True) == saved

    written = json.loads(group_collection_rule().model_dump_json(by_alias=True))
    written["steps"][0]["channel"] = "email"
    assert RuleDefinition.model_validate(written).digest() == group_collection_rule().digest()
    written["steps"][0]["channel"] = "whatsapp"
    changed = RuleDefinition.model_validate(written)
    assert changed.steps[0].model_dump()["channel"] == "whatsapp"
    assert changed.digest() != group_collection_rule().digest()
    written["steps"][0]["channel"] = "fax"
    with pytest.raises(ValidationError):
        RuleDefinition.model_validate(written)


def test_the_channels_are_the_ones_a_person_can_send_with() -> None:
    assert get_args(message_plans.NewMessage.model_fields["channel"].annotation) == get_args(Channel)
    assert [channel for channel in get_args(Channel) if channel_ready(channel)] == ["email"]


@pytest.mark.parametrize("time", ["00:00", "03:15", "23:59"])
def test_an_earlier_approval_still_loads_with_times_a_new_plan_may_not_use(time: str) -> None:
    rule = group_collection_rule()
    old = rule.model_copy(update={"steps": [
        each.model_copy(update={"schedule": each.schedule.model_copy(update={"local_time": time})}) for each in rule.steps]})
    validate_group_schedule(old)
    assert {index for index, _ in found(old)} == {0, 1, 2, 3}


# ---- What a new plan must respect --------------------------------------------------------------

def test_the_standard_plan_and_an_extended_one_have_no_problems() -> None:
    assert found(group_collection_rule()) == []
    extended = plan(step(-14), step(-3), step(0), step(3, "notify_owner", "07:00"), step(7), step(14), step(30, at="20:00"),
                    step(45, "stop"))
    validate_group_schedule(extended)
    assert found(extended) == [] and lead_days(extended) == 14
    assert lead_days(group_collection_rule()) == 3 and lead_days(plan(step(7), step(30))) == 3


@pytest.mark.parametrize("steps", [
    [step(0), step(7)],
    [step(0), step(30)],
    [step(30), step(7)],
    [step(0, anchor="issue_date"), step(7), step(30)],
])
def test_the_day_7_and_30_checks_the_order_and_the_due_date_are_structural(steps: list[Step]) -> None:
    with pytest.raises(ValueError):
        validate_group_schedule(plan(*steps))
    assert found(plan(*steps))


@pytest.mark.parametrize(("steps", "expected"), [
    ([step(7), step(30, at="08:59")], [(1, "Messages go out between 09:00 and 20:00")]),
    ([step(7, at="20:01"), step(30)], [(0, "Messages go out between 09:00 and 20:00")]),
    # A check that sends nothing may run at any time.
    ([step(7), step(20, "record_activity", "02:00"), step(30)], []),
    ([step(7), step(8, at="04:59"), step(30)], [(1, "Messages go out between 09:00 and 20:00"),
                                               (1, "This step is too close to the one before it")]),
    ([step(0), step(2), step(4), step(6), step(7, "record_activity", "20:00"), step(30)],
     [(3, "A client gets at most 3 messages in 7 days")]),
    ([step(0), step(2), step(4), step(7, at="09:00"), step(30)], []),
    ([step(3, "stop"), step(7), step(30)], [(0, "This always stops the plan here, so the steps after it never run")]),
    ([step(3, "stop", clauses=[Clause(when=IsTrue(fact="disputed"), then="stop")]), step(7), step(30)],
     [(0, "This always stops the plan here, so the steps after it never run")]),
    ([step(3, "record_activity", clauses=[Clause(when=IsTrue(fact="disputed"), then="stop")]), step(7), step(30)], []),
    ([step(0, name=" "), step(7), step(30)], [(0, "Give this step a name")]),
    ([step(1), step(7)], [(None, "Keep a check 30 days after the due date")]),
])
def test_each_problem_names_its_step(steps: list[Step], expected: list[tuple[int | None, str]]) -> None:
    assert found(plan(*steps)) == expected


def test_quiet_hours_cannot_move_a_message_outside_the_safe_hours() -> None:
    def with_quiet(start: str, end: str) -> list[tuple[int | None, str]]:
        return found(plan(step(7, at="19:30"), step(30), policy=Policy(quiet_hours=QuietHours(start=start, end=end))))

    assert with_quiet("18:00", "08:00") == [(0, "Messages go out between 09:00 and 20:00")]
    assert with_quiet("18:00", "09:30") == []
    assert with_quiet("12:00", "20:30") == [(0, "Messages go out between 09:00 and 20:00")]


def test_a_plan_cannot_shorten_the_pause_between_messages() -> None:
    rule = plan(step(7), step(30), policy=Policy(min_spacing_hours=19))
    assert found(rule) == [(None, "Leave at least 20 hours between two steps")]


def test_saving_names_the_step_to_change_and_never_reaches_storage(monkeypatch: pytest.MonkeyPatch) -> None:
    db = sandbox_database(monkeypatch)
    late = group_collection_rule("UTC").model_dump(mode="json", by_alias=True)
    late["steps"][2]["schedule"]["local_time"] = "21:00"
    refused = client_with_claims().put(f"{PATH}/{WORKFLOW}", json={"expected_revision": 0, "rule": late, "scope": SCOPE})
    assert refused.status_code == 422
    assert refused.json()["detail"] == ("Step 3 'Collection attempt 2': Messages go out between 09:00 and 20:00. "
                                        "Choose a time in between.")
    db.execute.assert_not_called()


# ---- Previews ----------------------------------------------------------------------------------

@pytest.fixture()
def preview(monkeypatch: pytest.MonkeyPatch) -> Any:
    monkeypatch.setitem(app.dependency_overrides, auth.principal,
                        lambda: auth.VerifiedPrincipal("workspace-user", "personal:workspace-user", True))
    client = TestClient(app, base_url="http://localhost")

    def ask(rule: RuleDefinition) -> Any:
        return client.post("/api/v1/automation/preview", json={
            "rule": rule.model_dump(mode="json", by_alias=True), "facts": FACTS.model_dump(),
            "issue_date": "2027-01-01", "due_date": "2027-01-20", "approved_at": "2027-01-01T04:00:00Z"})
    return ask


def test_a_tested_preview_brings_the_problems_the_words_and_the_channels(preview: Any) -> None:
    check = preview(plan(step(0, "send_due_notice"), step(7, "notify_owner"), step(30, at="21:00"))).json()["check"]
    assert [(p["step_index"], p["message"][:16]) for p in check["problems"]] == [(2, "Messages go out ")]
    assert [m["action"] for m in check["messages"]] == ["send_reminder", "send_due_notice"]
    assert all("{{client_name}}" in m["text"] for m in check["messages"])
    assert {c["channel"]: c["ready"] for c in check["channels"]} == {"email": True, **dict.fromkeys(OTHER_APPS, False)}


def test_steps_that_are_too_close_are_named_by_number(preview: Any) -> None:
    refused = preview(plan(step(0, name="Notice"), step(0, at="12:00", name="Again"), step(7), step(30)))
    assert refused.status_code == 422
    assert refused.json()["detail"] == "Step 2 'Again' is too close to step 1 'Notice'. The minimum spacing is 20 hours."


def test_the_largest_plan_fits_the_preview_request(preview: Any) -> None:
    checks = group_collection_rule().steps[0].clauses[0].when
    offsets = [-30, -20, -10, -3, 0, 7, 14, 21, 30, 40, 50, 60]
    steps = [step(offset, "record_activity", name="備" * 80, clauses=[Clause(when=checks, then="send_reminder"),
                                                                     Clause(when=IsTrue(fact="disputed"), then="request_review")])
             for offset in offsets]
    assert preview(plan(*steps)).status_code == 200


@pytest.mark.parametrize("channel", OTHER_APPS)
def test_a_step_for_another_app_is_held_in_the_preview_and_the_queue(channel: Channel) -> None:
    rule = plan(step(0, channel=channel), step(7), step(30))
    rows = forecast(rule, date(2027, 1, 1), date(2027, 1, 20), datetime(2027, 1, 1, tzinfo=UTC), FACTS).simulation
    assert rows and [row.blocked_by_safety for row in rows] == ["channel not available yet", None, None]
    queued = plan(step(0, channel=channel)).model_copy(update={"timezone": "UTC"})
    assert decide(input_for(queued, recipient_valid=True)) == ("request_review", "else")
    assert decide(input_for(queued.model_copy(update={"steps": [step(0)]}), recipient_valid=True)) == ("send_reminder", "else")


def test_a_step_for_another_app_never_becomes_an_email() -> None:
    w = build(plan(step(0, channel="viber"), step(7), step(30)))
    w.engine.run_due("w1", manila(2027, 1, 20, 9))
    assert not w.mail.sent
    job = next(job for job in w.store.state.jobs.values() if job.step_index == 0)
    assert (job.state, job.reason) == ("skipped", "viber sending not enabled")
    w.engine.run_due("w1", manila(2027, 1, 27, 9))
    assert len(w.mail.sent) == 1


# ---- One client, several invoices --------------------------------------------------------------

@pytest.mark.parametrize(("client_id", "sent"), [("cl_atlas", 1), ("cl_other", 2)])
def test_one_client_does_not_get_two_reminders_on_one_day(client_id: str, sent: int) -> None:
    w = build(group_collection_rule())
    with w.store.transaction() as state:
        state.clients["cl_other"] = replace(state.clients["cl_atlas"], id="cl_other", email="other@atlas.example")
        state.invoices["inv_49"] = replace(state.invoices["inv_48"], id="inv_49", client_id=client_id, number="INV-0049")
    w.engine.assign("ws_horizon", "inv_49", w.version, "conn_1", actor=OWNER, now=manila(2027, 1, 10, 10))
    w.engine.run_due("w1", manila(2027, 1, 17, 9))
    assert len(w.mail.sent) == sent
    skipped = [job.reason for job in w.store.state.jobs.values() if job.state == "skipped"]
    assert skipped == ["another reminder went to this client recently"] * (2 - sent)
    # The next day is far enough away: a later step is not held back for good.
    w.engine.run_due("w1", manila(2027, 1, 20, 9))
    assert len(w.mail.sent) == 2 * sent


# ---- Matching and history ----------------------------------------------------------------------

def test_matches_look_as_far_ahead_as_the_first_step(monkeypatch: pytest.MonkeyPatch) -> None:
    ws = str(UUID(int=900))
    monkeypatch.setattr(auth, "verify", lambda *_: auth.VerifiedPrincipal(subject="synthetic", workspace=ws, premium=True, role="owner"))
    row = {"invoice_id": str(UUID(int=1)), "client_id": str(UUID(int=2)), "invoice_number": "DUE-1", "issue_date": "2027-01-02",
           "due_date": "2027-01-24", "currency": "PHP", "outstanding_minor": 1000, "partly_paid": False, "reply_observed": False}
    read = MagicMock(return_value=json.dumps([row]).encode())
    monkeypatch.setattr(collection_api, "read_rpc", read)
    client = TestClient(app, base_url="http://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": ws, "Content-Type": "application/json"})
    path = "/api/v1/automation/group-collection/preview"

    def ask(rule: RuleDefinition, as_of: str = "2027-01-10") -> int:
        reply = client.post(path, json={"as_of": as_of, "all_clients": True, "all_folders": True,
                                        "rule": rule.model_dump(mode="json", by_alias=True)})
        return int(reply.status_code)

    assert ask(plan(step(-14), step(7), step(30))) == 200
    # The database adds three days itself, so it is asked about eleven days later.
    assert read.call_args.args[2]["p_as_of"] == "2027-01-21"
    # The same invoice is not due three days after 10 January, so a standard plan refuses it.
    assert ask(group_collection_rule()) == 503
    assert read.call_args.args[2]["p_as_of"] == "2027-01-10"
    assert ask(plan(step(-14), step(7), step(30)), "9999-12-25") == 422


def test_history_holds_every_step_of_an_extended_plan_and_no_gaps() -> None:
    def entry(steps: list[dict[str, object]], **changes: object) -> CollectionHistoryEntry:
        return CollectionHistoryEntry.model_validate({
            "id": "7", "recorded_at": "2026-12-20T04:30:00Z", "revision": 2, "workflow_name": "Retainers",
            "timezone": "Asia/Manila", "invoice_number": "INV-11", "status": "active", "hold": None, "steps": steps, **changes})

    steps: list[dict[str, object]] = [{"step_index": index, "name": f"Step {index}", "state": "scheduled", "retry_at": None,
              "run_at": f"2027-01-{index + 1:02}T01:00:00Z"} for index in range(12)]
    assert len(entry(steps).steps) == 12 and len(entry(steps[:2]).steps) == 2
    for wrong in ([], steps[:1], steps[1:], steps[:3] + steps[4:], [*steps, {**steps[0], "step_index": 12}]):
        with pytest.raises(ValidationError):
            entry(wrong)
    with pytest.raises(ValidationError):
        entry(steps, status="held", hold="missed_date")


def test_every_sending_action_has_words() -> None:
    rule = plan(step(0, "send_invoice"), step(7, "send_due_notice"), step(14, "send_reminder"), step(30, "send_final_notice"))
    check = forecast(rule, NOW.date(), NOW.date(), NOW, FACTS).check
    assert check and {m.action for m in check.messages} == SEND_ACTIONS

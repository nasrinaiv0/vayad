from datetime import UTC, date, datetime, timedelta
from unittest.mock import MagicMock

import psycopg
import pytest

from services.api import collection_worker
from services.api.automation import Clause, IsTrue, Policy, RuleDefinition, Schedule, Step
from services.api.collection_worker import DecisionInput, decide
from services.api.database import DATABASE_CA

NOW = datetime(2027, 1, 20, 9, tzinfo=UTC)


def input_for(rule: RuleDefinition, **changes: object) -> DecisionInput:
    return DecisionInput.model_validate({
        "rule": rule.model_dump(mode="json", by_alias=True), "digest": rule.digest(),
        "step_index": 0, "run_at": NOW, "local_intent": NOW.isoformat(),
        "approved_at": NOW, "at": NOW, "issue_date": date(2027, 1, 15),
        "due_date": NOW.date(), "total_minor": 1000, "paid_minor": 400,
        "disputed": False, "payment_pending": False, "proof_pending": False,
        "recipient_valid": None, "connection_healthy": True, "reply_observed": False,
        "sends_so_far": 0,
        **changes,
    })


def test_uses_the_approved_rule_and_ledger_facts() -> None:
    from services.api.automation import Compare

    rule = RuleDefinition(name="Collections", timezone="UTC", steps=[Step(
        name="Follow up", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00"),
        clauses=[Clause(when=Compare(fact="outstanding_minor", op="eq", value=600),
                        then="record_activity")],
        otherwise="send_reminder",
    )])
    assert decide(input_for(rule)) == ("record_activity", "if")
    assert decide(input_for(rule, paid_minor=0)) == ("send_reminder", "else")
    assert decide(input_for(rule, digest="0" * 64)) == ("invalid_approval", "")
    assert decide(input_for(rule, due_date=date(2027, 1, 21))) == ("stale_schedule", "")


def test_missing_durable_facts_hold_only_indeterminate_branches() -> None:
    rule = RuleDefinition(name="Collections", timezone="UTC", steps=[Step(
        name="Review", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00"),
        clauses=[Clause(when=IsTrue(fact="recipient_valid"), then="stop")],
        otherwise="request_review",
    )])
    assert decide(input_for(rule)) == ("missing_facts", "")
    assert decide(input_for(rule, recipient_valid=False)) == ("request_review", "else")
    rule.steps[0] = rule.steps[0].model_copy(update={"clauses": [
        Clause(when=IsTrue(fact="disputed"), then="request_review"),
        Clause(when=IsTrue(fact="extension_requested"), then="stop"),
    ]})
    assert decide(input_for(rule, disputed=True)) == ("request_review", "if")
    assert decide(input_for(rule)) == ("missing_facts", "")


def test_late_claim_skips_an_unchanged_occurrence() -> None:
    rule = RuleDefinition(name="Collections", timezone="UTC", steps=[Step(
        name="Stop", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00"),
        otherwise="stop",
    )])
    assert decide(input_for(rule, at=NOW + timedelta(hours=6))) == ("stop", "else")
    assert decide(input_for(rule, at=NOW + timedelta(hours=6, minutes=1))) == ("missed_run", "")

    rule = rule.model_copy(update={"policy": Policy(missed_run_grace_hours=0)})
    assert decide(input_for(rule, at=NOW + timedelta(seconds=30))) == ("stop", "else")
    assert decide(input_for(rule, at=NOW + timedelta(minutes=1))) == ("missed_run", "")


@pytest.mark.parametrize("heartbeat_available", [True, None])
def test_worker_checks_heartbeat_before_processing_and_reports_idle_batches(
    monkeypatch: pytest.MonkeyPatch, heartbeat_available: bool | None,
) -> None:
    monkeypatch.setenv(
        "VAYAD_COLLECTION_DATABASE_URL", "postgresql://worker@database.example.test/vayad",
    )
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.side_effect = [(True,), (heartbeat_available,)]
    run = MagicMock(return_value={})
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setattr(collection_worker, "run_batch", run)
    result = collection_worker.main()
    if heartbeat_available:
        assert result == 0
        run.assert_called_once_with(db)
        db.execute.assert_any_call("select vayad_private.record_collection_heartbeat(%s)", (0,))
    else:
        assert result == 1
        run.assert_not_called()


def test_collection_worker_never_claims_work_under_an_unapproved_login(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv(
        "VAYAD_COLLECTION_DATABASE_URL", "postgresql://worker@database.example.test/vayad",
    )
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.return_value = (False,)
    run = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setattr(collection_worker, "run_batch", run)
    assert collection_worker.main() == 1
    run.assert_not_called()


@pytest.mark.parametrize("status", ["healthy", "stale", "missing", "invalid"])
def test_health_check_uses_separate_role_and_alerts_on_unhealthy_state(
    monkeypatch: pytest.MonkeyPatch, caplog: pytest.LogCaptureFixture, status: str,
) -> None:
    monitor_url = "postgresql://monitor:synthetic@database.example.test/vayad"
    monkeypatch.setenv("VAYAD_COLLECTION_MONITOR_DATABASE_URL", monitor_url)
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.side_effect = [(True,), (status,)]
    run = MagicMock()
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setattr(collection_worker, "run_batch", run)
    assert collection_worker.check_heartbeat() == (0 if status == "healthy" else 1)
    assert connect.call_args.args == (monitor_url,)
    assert connect.call_args.kwargs["sslmode"] == "verify-full"
    assert connect.call_args.kwargs["sslrootcert"] == DATABASE_CA
    assert db.execute.call_args_list[1].args[1] == ("vayad_collection_monitor",)
    db.execute.assert_any_call("select vayad_private.collection_heartbeat_status()")
    run.assert_not_called()
    assert "synthetic" not in caplog.text
    if status in ("stale", "missing"):
        assert f"Collection worker heartbeat is {status}" in caplog.text


def test_a_failing_discovery_still_runs_due_jobs_and_the_heartbeat(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("VAYAD_COLLECTION_DATABASE_URL", "postgresql://worker@database.example.test/vayad")
    monkeypatch.setenv("VAYAD_GROUP_COLLECTION_SCAN", "1")
    monkeypatch.setenv("VERCEL_ENV", "preview")
    connect = MagicMock()
    db = connect.return_value.__enter__.return_value
    db.execute.return_value.fetchone.side_effect = [(True,), (True,)]
    run = MagicMock(return_value={"delivered": 2})
    monkeypatch.setattr(psycopg, "connect", connect)
    monkeypatch.setattr(collection_worker, "run_batch", run)
    monkeypatch.setattr(collection_worker, "discover_due_invoices",
                        MagicMock(side_effect=psycopg.errors.CheckViolation("poison candidate")))
    assert collection_worker.main() == 1
    run.assert_called_once_with(db)
    db.execute.assert_any_call("select vayad_private.record_collection_heartbeat(%s)", (2,))


def test_open_items_are_flagged_for_checkpoint_skipping() -> None:
    rule = RuleDefinition(name="Collections", timezone="UTC", steps=[Step(
        name="Day 7", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00"),
        otherwise="record_activity")], policy=Policy())
    assert not collection_worker.open_item(input_for(rule))
    for fact in ("disputed", "payment_pending", "proof_pending"):
        assert collection_worker.open_item(input_for(rule, **{fact: True}))


def test_claim_time_policy_checks_apply_to_delivery_only() -> None:
    from services.api.automation import QuietHours

    policy = Policy(quiet_hours=QuietHours(start="10:00", end="08:00"))
    send = Step(name="Notice", schedule=Schedule(anchor="due_date", offset_days=0, local_time="09:00"),
                otherwise="send_due_notice")
    rule = RuleDefinition(name="Dunning", timezone="UTC", policy=policy, steps=[send])
    assert decide(input_for(rule, at=NOW + timedelta(minutes=59)))[0] == "send_due_notice"
    assert decide(input_for(rule, at=NOW + timedelta(hours=1))) == ("request_review", "else")
    internal = rule.model_copy(update={"steps": [send.model_copy(update={"otherwise": "record_activity"})]})
    assert decide(input_for(internal, at=NOW + timedelta(hours=1)))[0] == "record_activity"

    friday = NOW + timedelta(days=2)
    weekend = rule.model_copy(update={"policy": Policy(business_days_only=True, missed_run_grace_hours=24)})
    claim = input_for(weekend, due_date=friday.date(), run_at=friday, local_intent=friday.isoformat(),
                      at=friday + timedelta(hours=16))
    assert decide(claim)[0] == "request_review"

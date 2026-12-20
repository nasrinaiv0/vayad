import json
from dataclasses import replace
from datetime import UTC, datetime
from unittest.mock import MagicMock
from uuid import UUID

import pytest
from fastapi.testclient import TestClient
from starlette.datastructures import State

from services.api import auth, collection_api
from services.api.automation import Policy, example_rule, group_collection_rule
from services.api.collection_decisions import ScenarioFacts, forecast
from services.api.main import app
from services.api.payments import create_portal_link

from .fixtures import OWNER, build, manila
from .test_automation import pay


def test_group_template_contract_preserves_the_existing_example(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(auth, "verify", lambda *_: auth.VerifiedPrincipal("actor", "personal:actor", True))
    client = TestClient(app, base_url="http://localhost")
    response = client.get("/api/v1/automation/group-collection/template", headers={
        "Authorization": "Bearer test", "X-Vayad-Workspace": "personal",
    })
    assert response.status_code == 200
    steps = response.json()["steps"]
    assert [step["schedule"]["offset_days"] for step in steps] == [-3, 0, 7, 30]
    assert [step.get("profile_checkpoint") for step in steps] == [None, None, 7, 30]
    assert example_rule().digest() == "013085a302e01002ca9e72fefe43ab4251d4cc8e5706f766d64e59b808377802"

    assert client.get(
        "/api/v1/automation/clients/83100000-0000-4000-8000-000000000001/collection-profile"
    ).status_code == 401


def test_three_clients_run_independently_through_default_sandbox_schedule() -> None:
    w = build(group_collection_rule())
    original = w.store.state.invoices["inv_48"]
    approved = manila(2027, 1, 10, 10)
    with w.store.transaction() as state:
        for n in (2, 3):
            client_id = f"fixture_client_{n}"
            invoice_id = f"fixture_invoice_{n}"
            state.clients[client_id] = replace(state.clients["cl_atlas"], id=client_id,
                                               email=f"client-{n}@example.test")
            state.invoices[invoice_id] = replace(original, id=invoice_id, client_id=client_id,
                                                 number=f"GROUP-{n}")
    tokens = []
    for n in (2, 3):
        invoice_id = f"fixture_invoice_{n}"
        token = create_portal_link(w.store, workspace_id="ws_horizon", invoice_id=invoice_id,
                                   now=approved, actor=OWNER)
        tokens.append(token)
        w.engine.portal_tokens[invoice_id] = token
        w.engine.assign("ws_horizon", invoice_id, w.version, "conn_1", actor=OWNER, now=approved)

    w.engine.run_due("courtesy", manila(2027, 1, 17, 9))
    assert pay(w, "group-full", 2_500_000, manila(2027, 1, 18), payment_id="full") == "applied"
    assert pay(replace(w, token=tokens[0]), "group-partial", 1_000_000,
               manila(2027, 1, 20, 8), payment_id="partial") == "applied"
    for at in (manila(2027, 1, 20, 9), manila(2027, 1, 27, 9), manila(2027, 2, 19, 9)):
        w.engine.run_due("collection", at)
        w.engine.run_due("restarted", at)

    entries = [e for e in w.store.state.activity if e.kind == "collection.no_response"]
    assert {(e.client_id, e.at, e.data["outstanding_minor"]) for e in entries} == {
        (client, at, amount)
        for client, amount in (("fixture_client_2", 1_500_000), ("fixture_client_3", 2_500_000))
        for at in (manila(2027, 1, 27, 9), manila(2027, 2, 19, 9))
    }
    assert len(entries) == 4
    assert all(e.data["prior_delivery_confirmed"] is False for e in entries)
    reminders = list(w.mail.sent.values())
    assert sum(m.recipient == "ap@atlas.example" for m in reminders) == 1
    assert sum(m.recipient == "client-3@example.test" for m in reminders) == 4
    assert sum(m.recipient == "client-2@example.test" and "₱15,000.00" in m.text
               for m in reminders) == 3


def test_group_preview_uses_verified_workspace_and_returns_a_cursor(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    workspace = "13200000-0000-4000-8000-000000000001"
    client_id = "13300000-0000-4000-8000-000000000001"
    invoice_id = "13400000-0000-4000-8000-000000000001"
    folder_id = "13500000-0000-4000-8000-000000000001"
    identity = auth.VerifiedPrincipal(subject="synthetic", workspace=workspace,
                                      premium=True, role="owner")
    monkeypatch.setattr(auth, "verify", lambda *_: identity)
    resolver = auth.SupabaseMembershipResolver("example.test", "synthetic")
    monkeypatch.setattr(app, "state", State({"jwt_config": None, "membership_resolver": resolver}))
    connect = MagicMock()
    monkeypatch.setattr(collection_api, "HTTPSConnection", connect)
    reply = connect.return_value.getresponse.return_value.__enter__.return_value
    reply.status = 200
    reply.headers.get_content_type.return_value = "application/json"
    entry = {"invoice_id": invoice_id, "client_id": client_id, "invoice_number": "FIXTURE-1",
             "due_date": "2027-01-20", "currency": "PHP", "outstanding_minor": 1000}
    reply.read.return_value = json.dumps([
        entry, {**entry, "invoice_id": "13400000-0000-4000-8000-000000000002"},
    ]).encode()
    client = TestClient(app, base_url="http://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": workspace,
    })
    path = "/api/v1/automation/group-collection/preview"
    assert client.post(path, json={}).status_code == 422
    response = client.post(path, json={"as_of": "2027-01-17", "client_ids": [client_id],
                                      "folder_ids": [folder_id], "limit": 1})
    assert response.status_code == 200, response.json()
    assert response.json()["next_after"] == invoice_id
    assert response.json()["items"][0]["outstanding_minor"] == 1000
    sent = connect.return_value.request.call_args.args
    assert sent[1] == "/rest/v1/rpc/preview_collection_scope"
    assert json.loads(sent[2])["p_workspace"] == workspace
    assert sent[3]["Authorization"] == "Bearer synthetic"
    assert "forecast" not in response.json()["items"][0]


def test_match_forecasts_are_computed_from_the_visible_invoices_only(monkeypatch: pytest.MonkeyPatch) -> None:
    clock = MagicMock()
    clock.now.return_value = datetime(2027, 1, 16, 17, tzinfo=UTC)
    monkeypatch.setattr(collection_api, "datetime", clock)
    ws = "13200000-0000-4000-8000-000000000001"
    manager = auth.VerifiedPrincipal(subject="synthetic", workspace=ws, premium=True, role="owner")
    monkeypatch.setattr(auth, "verify", lambda *_: manager)
    paid = {"invoice_id": "13400000-0000-4000-8000-000000000001",
            "client_id": "13300000-0000-4000-8000-000000000001", "invoice_number": "DUE-1",
            "issue_date": "2027-01-02", "due_date": "2027-01-20", "currency": "PHP",
            "outstanding_minor": 1000, "partly_paid": True, "reply_observed": False}
    replied = {**paid, "invoice_id": "13400000-0000-4000-8000-000000000002",
               "invoice_number": "DUE-2", "partly_paid": False, "reply_observed": True}
    read = MagicMock(return_value=json.dumps([paid, replied]).encode())
    monkeypatch.setattr(collection_api, "read_rpc", read)
    client = TestClient(app, base_url="http://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": ws,
    })
    rule = group_collection_rule()
    body = {"as_of": "2027-01-17", "all_clients": True, "all_folders": True,
            "rule": rule.model_dump(mode="json", by_alias=True)}
    path = "/api/v1/automation/group-collection/preview"
    response = client.post(path, json=body)
    assert response.status_code == 200, response.text
    first, second = response.json()["items"]
    assert first["forecast"]["payment_status"] == "partially_paid"
    assert first["forecast"]["issue_date"] == "2027-01-02"
    assert first["forecast"]["digest"] == rule.digest()
    assert first["forecast"]["occurrences"][0]["local"] == "2027-01-17T09:00:00+08:00"
    assert first["forecast"]["occurrences"][3]["local"] == "2027-02-19T09:00:00+08:00"
    assert [s["path"] for s in first["forecast"]["simulation"]] == ["outstanding"] * 4
    assert second["forecast"]["reply_observed"] is True
    assert all(s["path"] == "review" and not s["action"].startswith("send_")
               and s["profile_checkpoint"] is None for s in second["forecast"]["simulation"])
    read.assert_called_once()
    assert read.call_args.args[1] == "preview_collection_matches"
    assert read.call_args.args[2]["p_workspace"] == ws and "rule" not in read.call_args.args[2]
    for change in ({"outstanding_minor": 100}, {"reply_observed": False},
                   {"rule": example_rule().model_dump(mode="json")}):
        assert client.post(path, json={**body, **change}).status_code == 422
    read.assert_called_once()
    for invalid in ({"issue_date": "2028-01-02"}, {"outstanding_minor": 0}, {"reply_observed": None}):
        read.return_value = json.dumps([{**paid, **invalid}]).encode()
        assert client.post(path, json=body).status_code == 503
    read.return_value = json.dumps([paid]).encode()
    assert client.post(path, json={**body, "as_of": None}).status_code == 200
    assert read.call_args.args[2]["p_as_of"] == "2027-01-17"
    for mismatch in ({"after": paid["invoice_id"]}, {"as_of": "2027-01-16"},
                     {"all_clients": False, "client_ids": [ws]}):
        assert client.post(path, json={**body, **mismatch}).status_code == 503
    for invalid_page in ([replied, paid], [paid, paid], [paid, replied, replied]):
        read.return_value = json.dumps(invalid_page).encode()
        assert client.post(path, json={**body, "limit": 1}).status_code == 503
    read.reset_mock()
    for actor in (replace(manager, role="viewer"), replace(manager, premium=False)):
        monkeypatch.setattr(auth, "verify", MagicMock(return_value=actor))
        assert client.post(path, json=body).status_code == 403
    read.assert_not_called()


def test_invoice_forecast_tracks_local_discovery_cutoff_and_schedule_review() -> None:
    row = collection_api.MatchEvidence.model_validate_json(json.dumps({
        "invoice_id": "13400000-0000-4000-8000-000000000001",
        "client_id": "13300000-0000-4000-8000-000000000001", "invoice_number": "DUE-1",
        "issue_date": "2027-01-02", "due_date": "2027-01-20", "currency": "PHP",
        "outstanding_minor": 1000, "partly_paid": False, "reply_observed": False,
    }))
    rule = group_collection_rule()
    last_minute = datetime(2027, 1, 17, 15, 59, tzinfo=UTC)
    midnight = datetime(2027, 1, 17, 16, tzinfo=UTC)
    still_today = row.preview(rule, last_minute).forecast
    assert still_today and still_today.simulation
    assert still_today.simulation[0].blocked_by_safety == "missed run"
    assert still_today.simulation[1].blocked_by_safety is None
    assert "discovery_hold" not in still_today.model_dump()
    invalid = rule.model_copy(update={"policy": Policy(min_spacing_hours=96)})
    for definition, checked, reason in ((rule, midnight, "missed_date"),
                                         (invalid, last_minute, "invalid_schedule"),
                                         (invalid, midnight, "missed_date")):
        held = row.preview(definition, checked).forecast
        assert held and held.discovery_hold == reason
        assert held.occurrences == [] and held.simulation == []
        assert held.digest == definition.digest()


@pytest.mark.parametrize("open_item", ["disputed", "payment_pending", "proof_pending"])
def test_open_items_never_record_no_reply_checkpoints(open_item: str) -> None:
    w = build(group_collection_rule())
    with w.store.transaction() as state:
        if open_item == "disputed":
            state.invoices["inv_48"] = replace(state.invoices["inv_48"], disputed=True)
        elif open_item == "payment_pending":
            state.payments["pending"] = {"invoice_id": "inv_48", "status": "pending"}
        else:
            state.proofs["proof"] = {"invoice_id": "inv_48", "status": "pending_review"}
    for at in (manila(2027, 1, 17, 9), manila(2027, 1, 20, 9), manila(2027, 1, 27, 9), manila(2027, 2, 19, 9)):
        w.engine.run_due("collection", at)
    assert not [e for e in w.store.state.activity if e.kind == "collection.no_response"]


@pytest.mark.parametrize("fact", ["recipient_valid", "extension_requested"])
def test_match_cannot_assume_undocumented_recipient_or_extension_facts(fact: str) -> None:
    row = collection_api.MatchEvidence.model_validate_json(json.dumps({
        "invoice_id": str(UUID(int=801)), "client_id": str(UUID(int=802)), "invoice_number": "DUE-1",
        "issue_date": "2027-01-02", "due_date": "2027-01-20", "currency": "PHP",
        "outstanding_minor": 1000, "partly_paid": False, "reply_observed": False,
    }))
    rule = group_collection_rule()
    checked = datetime(2027, 1, 16, 17, tzinfo=UTC)
    rule.steps[0].clauses[0] = rule.steps[0].clauses[0].model_validate({
        "when": {"fact": fact, "equals": fact == "recipient_valid"}, "then": "send_invoice",
    })
    preview = row.preview(rule, checked).forecast
    assert preview and preview.discovery_hold == "missing_facts"
    assert preview.simulation == [] and preview.occurrences == []
    # Explicit test scenarios retain the user's supplied facts.
    facts = ScenarioFacts(payment_status="unpaid", outstanding_minor=1000,
                          overdue=False, days_past_due=0)
    demo = forecast(rule, row.issue_date, row.due_date, checked, facts)
    assert demo.simulation and demo.simulation[0].action == "send_invoice"
    assert demo.simulation[0].blocked_by_safety is None


def test_full_group_preview_accepts_a_valid_scope_but_keeps_a_bounded_body(monkeypatch: pytest.MonkeyPatch) -> None:
    ws = str(UUID(int=900))
    manager = auth.VerifiedPrincipal(subject="synthetic", workspace=ws, premium=True, role="owner")
    monkeypatch.setattr(auth, "verify", lambda *_: manager)
    monkeypatch.setattr(collection_api, "read_rpc", MagicMock(return_value=b"[]"))
    client = TestClient(app, base_url="http://localhost", headers={
        "Authorization": "Bearer synthetic", "X-Vayad-Workspace": ws, "Content-Type": "application/json",
    })
    definition = group_collection_rule().model_dump(mode="json", by_alias=True)
    for step in definition["steps"]:
        step["name"] = "備" * 80
        step["clauses"] = [{"when": {"not": {"not": {"not": {
            "fact": "outstanding_minor", "op": "gte", "value": 10**15,
        }}}}, "then": "send_final_notice"}] * 6
    payload = {"as_of": "2027-01-17", "rule": definition,
               **{key: [str(UUID(int=i+1)) for i in range(100)]
                  for key in ("client_ids", "folder_ids", "client_group_ids")}}
    body = json.dumps(payload, separators=(",", ":")).encode()
    collection_api.CollectionScope.model_validate_json(body)
    assert 16_384 < len(body) < 48 * 1024
    path = "/api/v1/automation/group-collection/preview"
    response = client.post(path, content=body)
    assert response.status_code == 200, response.text
    assert client.post(path, content=b" " * (48 * 1024) + body).status_code == 413
    assert client.post("/api/v1/automation/simulate", content=body).status_code == 413

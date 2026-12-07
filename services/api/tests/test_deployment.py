"""Exercise the production ASGI entrypoint with the hostnames Vercel supplies."""
import json
import os
import subprocess
import sys
from pathlib import Path
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from services.api.main import app


def test_api_security_headers_on_success_and_rejected_requests() -> None:
    client = TestClient(app, base_url="https://localhost")
    invalid_host = TestClient(app, base_url="https://invalid.example")
    responses = (
        client.get("/api/v1/health"),
        client.get("/api/v1/nonexistent"),
        invalid_host.get("/api/v1/health"),
        client.post("/api/v1/draft/quote", content="text"),
        client.post("/api/v1/draft/quote", json={"unsupported": True}),
    )
    assert [response.status_code for response in responses] == [200, 404, 400, 415, 422]
    for response in responses:
        assert response.headers["cache-control"] == "no-store"
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["x-frame-options"] == "DENY"
        assert response.headers["cross-origin-resource-policy"] == "same-origin"
        assert "frame-ancestors 'none'" in response.headers["content-security-policy"]


def test_http_telemetry_uses_a_server_id_and_omits_private_request_data(
    caplog: pytest.LogCaptureFixture,
) -> None:
    client = TestClient(app, base_url="https://localhost")
    response = client.get("/api/v1/personal/drafts/93000000-0000-4000-8000-000000000001?item=private-name",
                          headers={"X-Request-ID": "private-header", "Authorization": "Bearer private-token"})
    assert response.status_code == 401
    request_id = response.headers["X-Request-ID"]
    assert UUID(hex=request_id).version == 4
    messages = [json.loads(record.message) for record in caplog.records if record.name == "vayad.http"]
    assert len(messages) == 1
    assert messages == [{"event": "http.response", "request_id": request_id,
                         "operation": "getCompletePersonalDraft", "status": 401,
                         "duration_ms": messages[0]["duration_ms"]}]
    assert messages[0]["duration_ms"] >= 0
    assert "private-" not in caplog.text and "93000000" not in caplog.text


def test_deployed_api_paths_and_hosts() -> None:
    # Import the app in a fresh process, as a function cold start does.
    code = """
from fastapi.testclient import TestClient
from api.index import app

for hostname in ('build.vayad.example', 'branch.vayad.example', 'vayad.example'):
    with TestClient(app, base_url='https://' + hostname) as client:
        response = client.get('/api/v1/health')
        assert response.status_code == 200, response.text
        assert response.json()['mode'] == 'draft-only'
        assert client.get('/api/v1/templates').status_code == 200

with TestClient(app, base_url='https://unconfigured.example') as client:
    assert client.get('/api/v1/health').status_code == 400
"""
    result = subprocess.run(
        [sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[3],
        env={**os.environ, "VERCEL": "1", "VERCEL_ENV": "production",
             "VERCEL_URL": "build.vayad.example",
             "VERCEL_BRANCH_URL": "branch.vayad.example",
             "VERCEL_PROJECT_PRODUCTION_URL": "vayad.example"}, check=True, capture_output=True, text=True,
    )
    events = [json.loads(line) for line in result.stderr.splitlines() if line.startswith("{")]
    assert sum(event["event"] == "http.response" and event["operation"] == "getHealth"
               for event in events) == 3


def test_public_aliases_are_restricted_to_vercel_production() -> None:
    code = """
import os
from fastapi.testclient import TestClient
from api.index import app

for hostname in ('vayad.vercel.app', 'vayad.nasrinai.com'):
    with TestClient(app, base_url='https://' + hostname) as client:
        assert client.get('/api/v1/health').status_code == int(os.environ['EXPECTED_STATUS'])
with TestClient(app, base_url='https://other.nasrinai.com') as client:
    assert client.get('/api/v1/health').status_code == 400
"""
    for vercel, environment, status in (("1", "production", "200"),
                                        ("1", "preview", "400"),
                                        ("0", "production", "400")):
        subprocess.run(
            [sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[3],
            env={**os.environ, "VERCEL": vercel, "VERCEL_ENV": environment,
                 "VERCEL_URL": "build.example", "VERCEL_BRANCH_URL": "branch.example",
                 "VERCEL_PROJECT_PRODUCTION_URL": "vayad.vercel.app",
                 "EXPECTED_STATUS": status}, check=True,
        )

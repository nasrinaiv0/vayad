"""Exercise the production ASGI entrypoint with the hostnames Vercel supplies."""
import os
import subprocess
import sys
from pathlib import Path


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
    subprocess.run(
        [sys.executable, "-c", code], cwd=Path(__file__).resolve().parents[3],
        env={**os.environ, "VERCEL": "1", "VERCEL_ENV": "production",
             "VERCEL_URL": "build.vayad.example",
             "VERCEL_BRANCH_URL": "branch.vayad.example",
             "VERCEL_PROJECT_PRODUCTION_URL": "vayad.example"}, check=True,
    )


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

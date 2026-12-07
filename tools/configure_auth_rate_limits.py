"""Inspect and tighten the three Vayad sign-in buckets in Supabase Auth."""

import argparse
import json
import os
import re
from http.client import HTTPException, HTTPSConnection

# Refill limits per IP per five minutes. Supabase applies its own burst allowance.
LIMITS = {"rate_limit_otp": 10, "rate_limit_verify": 10, "rate_limit_token_refresh": 100}


def request_limits(project_ref: str, token: str, changes: dict[str, int] | None = None) -> dict[str, int]:
    method = "GET" if changes is None else "PATCH"
    path = f"/v1/projects/{project_ref}/config/auth"
    headers = {"Authorization": f"Bearer {token}", "Accept": "application/json"}
    content = None
    if changes is not None:
        content = json.dumps(changes).encode()
        headers["Content-Type"] = "application/json"

    connection = HTTPSConnection("api.supabase.com", timeout=15)
    try:
        connection.request(method, path, body=content, headers=headers)
        response = connection.getresponse()
        if not 200 <= response.status < 300:
            raise ValueError(f"Supabase Auth configuration {method} returned HTTP {response.status}")
        if changes is not None:
            return {}
        settings = json.load(response)
    finally:
        connection.close()

    if not isinstance(settings, dict):
        raise TypeError("Supabase Auth configuration returned an unexpected response")
    limits = {key: settings.get(key) for key in LIMITS}
    if any(type(value) is not int or value < 1 for value in limits.values()):
        raise ValueError("Could not verify current Supabase Auth rate limits")
    return limits


def configure(
    project_ref: str, token: str, *, apply: bool
) -> tuple[dict[str, int], dict[str, int]]:
    if re.fullmatch(r"[a-z0-9]{20}", project_ref) is None:
        raise ValueError("Use the Supabase project reference")
    if re.fullmatch(r"[!-~]+", token) is None:
        raise ValueError("Invalid Supabase Management API credential format")
    before = request_limits(project_ref, token)
    desired = {key: min(before[key], maximum) for key, maximum in LIMITS.items()}
    changes = {key: value for key, value in desired.items() if value != before[key]}
    if changes and apply:
        request_limits(project_ref, token, changes)
        if request_limits(project_ref, token) != desired:
            raise ValueError("Provider read-back did not match the requested rate limits")
    return before, desired


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("project_ref", help="20-character Supabase project reference")
    parser.add_argument("--apply", action="store_true", help="Apply tighter limits and read them back")
    options = parser.parse_args()
    token = os.getenv("SUPABASE_ACCESS_TOKEN", "").strip()
    if not token:
        parser.error("SUPABASE_ACCESS_TOKEN must be set in the operator environment")
    try:
        before, desired = configure(options.project_ref, token, apply=options.apply)
    except json.JSONDecodeError:
        parser.exit(1, "Supabase Auth configuration returned invalid JSON\n")
    except (TypeError, ValueError) as error:
        parser.exit(1, f"{error}\n")
    except (OSError, HTTPException):
        parser.exit(1, "Unable to contact Supabase Auth configuration service\n")
    report = {"verified": desired} if options.apply else {"current": before, "proposed": desired}
    print(json.dumps(report))


if __name__ == "__main__":
    main()

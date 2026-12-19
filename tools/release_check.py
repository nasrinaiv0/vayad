"""Read-only checks for the locked draft release. Never deploys or authorizes release."""
import argparse
import http.client
import json
import re
import subprocess
import sys

REPO = "https://github.com/nasrinaiv0/vayad.git"
PRODUCTION = "vayad.nasrinai.com"
PATHS = ("health", "capabilities", "settings/status")
DISABLED = (
    "issuance", "payments_live", "email_live", "demo_fixtures", "voice_input", "document_scan",
    "premium_designs", "complete_drafts_configured", "draft_privacy_configured",
    "personal_summary_configured", "group_collection_sandbox_configured", "payment_portal_sandbox",
    "mail_connections_configured",
)


class Blocked(Exception):
    """A safe diagnostic containing no response bodies or credentials."""


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL,
                                   text=True, timeout=25).strip()


def check_head(sha):
    if not re.fullmatch("[0-9a-f]{40}", sha) or git("rev-parse", "HEAD") != sha:
        raise Blocked("Expected full revision does not match HEAD")
    if git("status", "--porcelain"):
        raise Blocked("Use a clean checkout")
    if git("ls-remote", "--exit-code", REPO, "refs/heads/main") != sha + "\trefs/heads/main":
        raise Blocked("Remote main does not match")


def verify_target(stage, host):
    if stage == "production" and host == PRODUCTION:
        return
    if stage == "preview" and re.fullmatch(r"vayad-[a-z0-9]{9}-nasrinai-inc\.vercel\.app", host):
        return
    raise Blocked("Use the exact Vayad deployment host for this stage")


def fetch(host, path, sha):
    connection = http.client.HTTPSConnection(host, timeout=10)
    try:
        connection.request("GET", "/api/v1/" + path, headers={"Accept": "application/json"})
        response = connection.getresponse()
        if (response.status != 200 or response.getheader("X-Vayad-Revision") != sha
                or response.getheader("Cache-Control") != "no-store"
                or response.headers.get_content_type() != "application/json"):
            raise Blocked(f"{path} failed status, revision or header checks")
        data = response.read(32769)
        if len(data) > 32768:
            raise Blocked("Unexpected response size")
        return json.loads(data)
    finally:
        connection.close()


def check_status(data):
    if data["health"] != {"status": "ok", "mode": "draft-only"}:
        raise Blocked("Health mismatch")
    caps = data["capabilities"]
    settings = data["settings/status"]
    for current in (caps, settings["capabilities"]):
        if (current["mode"] != "draft-only" or current["verified_identity"] is not True
                or current["ai_assistant"] is not True
                or set(current) != {"mode", "verified_identity", "ai_assistant", *DISABLED}
                or any(current[key] is not False for key in DISABLED)):
            raise Blocked("Unexpected draft release capabilities")
    providers = settings["providers"]
    if (settings["automation_mode"] != "preview-only"
            or sorted(p["id"] for p in providers) != ["gmail", "maya", "outlook", "paymongo"]
            or any(p["connection_available"] is not False for p in providers)):
        raise Blocked("Unexpected provider availability")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["preview", "production"])
    parser.add_argument("host")
    parser.add_argument("sha")
    args = parser.parse_args()
    try:
        verify_target(args.stage, args.host)
        check_head(args.sha)
        check_status({path: fetch(args.host, path, args.sha) for path in PATHS})
        check_head(args.sha)
    except Blocked as error:
        sys.exit(f"BLOCKED: {error}")
    except (OSError, http.client.HTTPException, subprocess.SubprocessError, KeyError, TypeError,
            ValueError, RecursionError):
        sys.exit("BLOCKED: unavailable source, deployment or invalid response")
    print(json.dumps({"stage": args.stage, "host": args.host, "sha": args.sha,
                      "draft_smoke": "passed", "release_authorized": False}))


if __name__ == "__main__":
    main()

"""Read-only checks for the locked draft release. Never deploys or authorizes release."""
import argparse
import http.client
import json
import re
import subprocess
import sys
from html.parser import HTMLParser

REPO_REF = "/repos/nasrinaiv0/vayad/git/ref/heads/main"
PROVIDER_KINDS = {"gmail": "email", "outlook": "email", "maya": "payment", "paymongo": "payment"}
PRODUCTION = "vayad.nasrinai.com"
PATHS = ("health", "capabilities", "settings/status")
DISABLED = (
    "issuance", "payments_live", "email_live", "demo_fixtures", "voice_input", "document_scan",
    "premium_designs", "draft_privacy_configured",
    "personal_summary_configured", "group_collection_sandbox_configured", "payment_portal_sandbox",
    "mail_connections_configured", "invoice_email_configured", "mailboxes_configured", "follow_ups_configured",
)
# On for customers since 24 December 2026, off in every preview.
PRODUCTION_ONLY = "complete_drafts_configured"
AI_FEATURES = {"designs", "help", "backgrounds"}


class Blocked(Exception):
    """A safe diagnostic containing no response bodies or credentials."""


def parse_response(response):
    def unique(pairs):
        result = dict(pairs)
        if len(result) != len(pairs):
            raise Blocked("Duplicate JSON field")
        return result

    def reject(_):
        raise Blocked("Invalid JSON number")

    data = response.read(32769)
    if len(data) > 32768:
        raise Blocked("Unexpected response size")
    parsed = json.loads(data.decode("utf-8"), object_pairs_hook=unique, parse_constant=reject)
    if not isinstance(parsed, dict):
        raise Blocked("Invalid response structure")
    return parsed


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL,
                                   text=True, timeout=25).strip()


def check_head(sha):
    if not re.fullmatch("[0-9a-f]{40}", sha) or git("rev-parse", "HEAD") != sha:
        raise Blocked("Expected full revision does not match HEAD")
    if git("status", "--porcelain"):
        raise Blocked("Use a clean checkout")
    # Git configuration may redirect a URL or silently supply credentials. Read the
    # exact public ref anonymously without redirects, helpers or local URL rewrites.
    connection = http.client.HTTPSConnection("api.github.com", timeout=10)
    try:
        connection.request("GET", REPO_REF, headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "Vayad-release-check",
            "Cache-Control": "no-cache",
        })
        response = connection.getresponse()
        if response.status != 200 or response.headers.get_content_type() != "application/json":
            raise Blocked("Cannot verify remote main")
        ref = parse_response(response)
        commit = ref.get("object")
        if (ref.get("ref") != "refs/heads/main" or not isinstance(commit, dict)
                or commit.get("type") != "commit" or commit.get("sha") != sha):
            raise Blocked("Remote main does not match")
    finally:
        connection.close()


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
        return parse_response(response)
    finally:
        connection.close()


class AppShell(HTMLParser):
    """Read only the public revision and entry module, without executing scripts."""

    def __init__(self):
        super().__init__()
        self.revisions = []
        self.modules = []
        self.roots = 0

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "meta" and fields.get("name") == "vayad-revision":
            self.revisions.append(fields.get("content"))
        if tag == "script" and fields.get("type") == "module":
            self.modules.append(fields.get("src"))
        if tag == "div" and fields.get("id") == "root":
            self.roots += 1


def check_web(host, sha):
    # The API can be healthy even when the owner rewrite is missing or serves an older app.
    entry = None
    for path in ("/", "/owner"):
        connection = http.client.HTTPSConnection(host, timeout=10)
        try:
            connection.request("GET", path, headers={"Accept": "text/html", "Cache-Control": "no-cache"})
            response = connection.getresponse()
            if response.status != 200 or response.headers.get_content_type() != "text/html":
                raise Blocked(f"Unexpected response at {path}")
            body = response.read(65537)
            if len(body) > 65536:
                raise Blocked(f"Oversized page at {path}")
            page = AppShell()
            page.feed(body.decode("utf-8"))
            page.close()
            if (page.revisions != [sha] or page.roots != 1 or len(page.modules) != 1
                    or not re.fullmatch(r"/assets/[a-zA-Z0-9_-]+[.]js", page.modules[0] or "")
                    or (entry is not None and entry != page.modules[0])):
                raise Blocked(f"Unexpected web application or revision at {path}")
            entry = page.modules[0]
        finally:
            connection.close()


def check_status(stage, data):
    if set(data) != set(PATHS) or data["health"] != {"status": "ok", "mode": "draft-only"}:
        raise Blocked("Health mismatch")
    caps = data["capabilities"]
    settings = data["settings/status"]
    if not isinstance(settings, dict) or set(settings) != {"capabilities", "ai_setup", "automation_mode", "providers"}:
        raise Blocked("Unexpected settings response")
    live = stage == "production"
    # Setup is what the server can run. The owner's switches decide what does, so only paid backgrounds are pinned.
    setup = settings["ai_setup"]
    if (not isinstance(setup, dict) or set(setup) != AI_FEATURES or setup["backgrounds"] is not live
            or any(not isinstance(value, bool) for value in setup.values())):
        raise Blocked("Unexpected AI setup")
    for current in (caps, settings["capabilities"]):
        if (not isinstance(current, dict) or current.get("mode") != "draft-only" or current.get("verified_identity") is not True
                or current.get("ai_assistant") is not True
                or set(current) != {"mode", "verified_identity", "ai_assistant", "ai_designs_configured",
                                    "ai_backgrounds_configured", "message_apps", PRODUCTION_ONLY, *DISABLED}
                or current["message_apps"] != []
                or not isinstance(current["ai_designs_configured"], bool)
                or not isinstance(current["ai_backgrounds_configured"], bool)
                or (current["ai_backgrounds_configured"] and not live)
                or current[PRODUCTION_ONLY] is not live
                or any(current[key] is not False for key in DISABLED)):
            raise Blocked("Unexpected draft release capabilities")
    providers = settings["providers"]
    if (settings["automation_mode"] != "preview-only" or not isinstance(providers, list)
            or len(providers) != len(PROVIDER_KINDS)):
        raise Blocked("Unexpected provider availability")
    remaining = PROVIDER_KINDS.copy()
    for entry in providers:
        if (not isinstance(entry, dict) or set(entry) != {"id", "kind", "connection_available"}
                or not isinstance(entry["id"], str) or entry["id"] not in remaining
                or entry["kind"] != remaining.pop(entry["id"]) or entry["connection_available"] is not False):
            raise Blocked("Unexpected provider identity, type or availability")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["preview", "production"])
    parser.add_argument("host")
    parser.add_argument("sha")
    args = parser.parse_args()
    try:
        verify_target(args.stage, args.host)
        check_head(args.sha)
        check_status(args.stage, {path: fetch(args.host, path, args.sha) for path in PATHS})
        check_web(args.host, args.sha)
        check_head(args.sha)
    except Blocked as error:
        sys.exit(f"BLOCKED: {error}")
    except (OSError, http.client.HTTPException, subprocess.SubprocessError, KeyError, TypeError,
            ValueError, RecursionError):
        sys.exit("BLOCKED: unavailable source, deployment or invalid response")
    print(json.dumps({"stage": args.stage, "host": args.host, "sha": args.sha,
                      "draft_smoke": "passed", "owner_route": "passed", "release_authorized": False}))


if __name__ == "__main__":
    main()

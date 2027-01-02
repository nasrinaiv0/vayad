"""Ask GitHub for as few Macs as possible, and ask again when it had none.

GitHub is short of Macs with Xcode 27. It drops a job that gets no machine within
15 minutes, and the check stays red although nothing was tested.

    python3 -m tools.mac_checks sources 65 66   checks the current PR heads in this candidate
    python3 -m tools.mac_checks plan    lists the device families that need a Mac
    python3 -m tools.mac_checks retry   asks again for jobs that never got one

Both run in GitHub Actions on the runner's own Python and GitHub CLI.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from collections.abc import Callable, Iterable
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

FAMILIES = ("iPhone", "iPad")
# Everything the Apple build and its tests read. If these match, so does the result.
INPUTS = (
    "apps/apple", "contracts/policies", "contracts/markets", "contracts/templates", "contracts/messages",
    "public/logo", "public/film", "apps/web/tests/fixtures/line-items.xlsx",
    "tools/prepare-branding.py", "tools/app_release.py", "tools/apple_signing.py", ".github/workflows/mobile-verification.yml",
)
# A pass counts while its pictures can still be downloaded. GitHub keeps them for 7 days.
REUSE = timedelta(days=6)
HISTORY = 200
# Each try waits up to 15 minutes for a Mac, so this covers about three hours.
ATTEMPTS = 12
MAC = "xcode-27"
TESTFLIGHT = "iPhone app to TestFlight"

Json = dict[str, Any]


def github(path: str, *, post: bool = False) -> Json:
    done = subprocess.run(
        ["gh", "api", *(["--method", "POST"] if post else []), f"repos/{os.environ['GITHUB_REPOSITORY']}/{path}"],
        check=True, stdout=subprocess.PIPE, text=True, timeout=60,
    )
    found: Json = json.loads(done.stdout or "{}")
    return found


def report(text: str) -> None:
    print(text)
    if summary := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(summary, "a", encoding="utf-8") as notes:
            notes.write(text + "\n\n")


def verify_sources(numbers: list[str], root: Path) -> None:
    """Check the actual release PR head, before requesting a Mac or merging it once."""
    for number in numbers:
        if not number.isdecimal():
            raise SystemExit("Expected numeric source PR numbers.")
        pull = github(f"pulls/{number}")
        sha = pull["head"]["sha"]
        if (pull["base"]["ref"] != "main" or not re.fullmatch("[0-9a-f]{40}", sha)
                or subprocess.run(["git", "merge-base", "--is-ancestor", sha, "HEAD"], cwd=root, check=False).returncode):
            raise SystemExit(f"Check source PR #{number}. Its current main-bound head must be in this candidate.")
        report(f"Includes #{number} at `{sha}`.")


def passes(checks: Iterable[Json], now: datetime) -> dict[str, str]:
    """The device families with a recent pass among one commit's checks, and where to see it."""
    found = {}
    for check in checks:
        family = check["name"].removeprefix("apple (").removesuffix(")")
        if (check["conclusion"] == "success" and check["app"]["slug"] == "github-actions"
                and check["name"] == f"apple ({family})" and family in FAMILIES
                and now - datetime.fromisoformat(check["completed_at"]) < REUSE):
            found[family] = check["html_url"]
    return found


def apple_files(commit: str, root: Path) -> str | None:
    done = subprocess.run(
        ["git", "rev-parse", *(f"{commit}:{path}" for path in INPUTS)],
        cwd=root, capture_output=True, text=True, check=False,
    )
    return done.stdout if done.returncode == 0 else None


def reusable(head: str, lookup: Callable[[str], Iterable[Json]], now: datetime, root: Path) -> dict[str, str]:
    """Passes of exactly these Apple files, on this commit or one it is built on."""
    wanted = apple_files(head, root)
    if wanted is None:
        return {}
    log = subprocess.run(
        ["git", "rev-list", f"--max-count={HISTORY}", head], cwd=root, check=True, stdout=subprocess.PIPE, text=True,
    )
    found: dict[str, str] = {}
    for commit in log.stdout.split():
        if len(found) == len(FAMILIES):
            break
        if apple_files(commit, root) != wanted:
            continue
        try:
            found = passes(lookup(commit), now) | found
        except (subprocess.SubprocessError, ValueError, KeyError) as error:
            print(f"Could not read the checks of {commit}: {error}", file=sys.stderr)
    return found


def plan(head: str) -> None:
    earlier = reusable(
        head, lambda commit: github(f"commits/{commit}/check-runs?per_page=100")["check_runs"],
        datetime.now(UTC), Path.cwd(),
    )
    devices = [family for family in FAMILIES if family not in earlier]
    with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
        output.write(f"devices={json.dumps(devices)}\n")
    for family in FAMILIES:
        report(f"{family}: not tested again. The same Apple files passed here: {earlier[family]}" if family in earlier
               else f"{family}: needs a Mac.")


def never_got_a_mac(job: Json) -> bool:
    return job["conclusion"] == "cancelled" and not job["steps"] and not job["runner_name"] and MAC in job["labels"]


def outdated(run: Json) -> str | None:
    """Why nobody waits for this run any more, or None."""
    if (run["head_repository"] or {}).get("full_name") != run["repository"]["full_name"]:
        return "It comes from another repository."
    if run["event"] == "pull_request" and run["pull_requests"]:
        pull = github(f"pulls/{run['pull_requests'][0]['number']}")
        if pull["state"] != "open":
            return "The pull request is closed."
        return None if pull["head"]["sha"] == run["head_sha"] else "The pull request has a newer commit."
    if run["event"] in ("push", "workflow_dispatch") and run["name"] == TESTFLIGHT and run["head_branch"] == "main":
        newest = github(f"actions/workflows/{run['workflow_id']}/runs?branch=main&per_page=1")["workflow_runs"]
        return None if newest and newest[0]["id"] == run["id"] else "A newer TestFlight build replaced it."
    return "It is neither an open pull request nor a TestFlight build."


def keep_waiting(run: Json, jobs: Iterable[Json]) -> str | None:
    """Why the jobs of this run are left as they are, or None to ask for a Mac again."""
    jobs = list(jobs)
    if run["conclusion"] != "failure":
        return f"The run ended as {run['conclusion']}."
    broken = [job["name"] for job in jobs if job["conclusion"] not in ("success", "skipped") and not never_got_a_mac(job)]
    if broken:
        return f"These need a fix, not another try: {', '.join(broken)}."
    if not any(map(never_got_a_mac, jobs)):
        return "Every job got its machine."
    if run["run_attempt"] >= ATTEMPTS:
        return f"GitHub had no Mac in {ATTEMPTS} tries. Run the failed jobs again later."
    return None


def retry(event: Json) -> None:
    run = event["workflow_run"]
    reason = outdated(run)
    if reason is None:
        jobs = github(f"actions/runs/{run['id']}/attempts/{run['run_attempt']}/jobs?per_page=100")["jobs"]
        reason = keep_waiting(run, jobs)
    if reason:
        report(f"Left as it is. {reason}")
        return
    github(f"actions/runs/{run['id']}/rerun-failed-jobs", post=True)
    report(f"GitHub had no Mac on try {run['run_attempt']} of {ATTEMPTS}, so it was asked again.")


if __name__ == "__main__":
    match sys.argv[1:]:
        case ["sources", *numbers] if numbers:
            verify_sources(numbers, Path.cwd())
        case ["plan"]:
            plan("HEAD")
        case ["retry"]:
            retry(json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text(encoding="utf-8")))
        case _:
            sys.exit(__doc__)

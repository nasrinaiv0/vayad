import json
import re
import subprocess
import tempfile
import unittest
from datetime import UTC, datetime
from io import StringIO
from pathlib import Path
from typing import ClassVar
from unittest.mock import patch

from tools import mac_checks

ROOT = Path(__file__).resolve().parents[1]
WORKFLOWS = ROOT / ".github/workflows"
NOW = datetime(2026, 12, 25, 12, tzinfo=UTC)


def check(name, conclusion="success", completed="2026-12-24T12:00:00Z", app="github-actions"):
    return {"name": name, "conclusion": conclusion, "completed_at": completed, "app": {"slug": app}, "html_url": f"https://example.test/{name}"}


def job(name, conclusion, *, steps=8, runner="GitHub Actions 1", label="xcode-27"):
    return {"name": name, "conclusion": conclusion, "steps": [{}] * steps, "runner_name": runner, "labels": [label]}


def refused(name):
    return job(name, "cancelled", steps=0, runner="")


class ReleaseInputs(unittest.TestCase):
    def test_combined_candidate_must_include_the_current_head_of_each_source(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)

            def git(*args):
                return subprocess.run(
                    ["git", "-c", "user.name=review", "-c", "user.email=check@example.test",
                     "-c", "commit.gpgsign=false", *args],
                    cwd=root, capture_output=True, text=True, check=True,
                ).stdout.strip()

            git("init", "-q")
            git("commit", "--allow-empty", "-qm", "part")
            part = git("rev-parse", "HEAD")
            git("commit", "--allow-empty", "-qm", "update")
            update = git("rev-parse", "HEAD")
            git("checkout", "--detach", part)
            git("commit", "--allow-empty", "-qm", "combined")
            branch = {"base": {"ref": "main"}, "head": {"sha": part}}
            with patch.object(mac_checks, "github", return_value=branch) as github, patch.object(mac_checks, "report"):
                mac_checks.verify_sources(["65", "66"], root)
                self.assertEqual([call.args[0] for call in github.call_args_list], ["pulls/65", "pulls/66"])
                for change in [{"head": {"sha": update}}, {"head": {"sha": "--help"}}, {"base": {"ref": "other"}}]:
                    github.return_value = {**branch, **change}
                    with self.assertRaisesRegex(SystemExit, "#65"):
                        mac_checks.verify_sources(["65"], root)

    def test_release_source_check_uses_the_real_head_without_store_keys(self):
        workflow = (WORKFLOWS / "mobile-verification.yml").read_text().split("\n  apple:\n")[0]
        self.assertIn("if: github.event.pull_request.number == 73", workflow)
        self.assertIn("python3 -m tools.mac_checks sources 65 66 67 68 69 70 71 72", workflow)
        self.assertIn("ref: ${{ github.event.pull_request.head.sha }}", workflow)
        self.assertIn("fetch-depth: 0", workflow)
        self.assertIn("pull-requests: read", workflow)
        self.assertNotIn("secrets.", workflow)


class ReuseTests(unittest.TestCase):
    """A Mac is only skipped when the same Apple files passed on one recently."""

    def test_a_recent_pass_on_the_same_files_is_reused(self):
        found = mac_checks.passes([check("apple (iPhone)"), check("android")], NOW)
        self.assertEqual(found, {"iPhone": "https://example.test/apple (iPhone)"})

    def test_anything_but_a_recent_pass_from_github_still_needs_a_mac(self):
        for bad in (check("apple (iPhone)", "failure"), check("apple (iPhone)", "cancelled"), check("apple (iPhone)", "skipped"),
                    check("apple (iPhone)", None, None), check("apple (iPhone)", completed="2026-12-18T11:59:00Z"),
                    check("apple (iPhone)", app="someone-else")):
            self.assertEqual(mac_checks.passes([bad], NOW), {}, bad)

    def test_changed_apple_files_need_both_macs_and_unchanged_ones_none(self):
        with tempfile.TemporaryDirectory() as scratch:
            root = Path(scratch)

            def git(*arguments):
                return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.test", "-c", "commit.gpgsign=false", *arguments],
                                      cwd=root, check=True, capture_output=True, text=True).stdout.strip()

            def commit(path, text):
                (root / path).parent.mkdir(parents=True, exist_ok=True)
                (root / path).write_text(text)
                git("add", "-A")
                git("commit", "-qm", path)
                return git("rev-parse", "HEAD")

            git("init", "-q")
            for path in mac_checks.INPUTS:
                commit(path if Path(path).suffix else f"{path}/a", "1")
            tested = git("rev-parse", "HEAD")
            looked = []

            def lookup(sha):
                looked.append(sha)
                return [check("apple (iPhone)"), check("apple (iPad)")] if sha == tested else []

            web = commit("apps/web/a.css", "1")
            self.assertEqual(set(mac_checks.reusable(web, lookup, NOW, root)), {"iPhone", "iPad"})
            for path in mac_checks.INPUTS:
                changed = commit(path if Path(path).suffix else f"{path}/a", "2")
                self.assertEqual(mac_checks.reusable(changed, lookup, NOW, root), {}, path)
            self.assertNotIn(web, looked[len([web, tested]):], "Commits with other Apple files aren't looked up")

    def test_github_being_unreachable_never_skips_a_mac(self):
        def broken(_):
            raise subprocess.CalledProcessError(1, "gh")
        with patch("sys.stderr", StringIO()) as log:
            self.assertEqual(mac_checks.reusable("HEAD", broken, NOW, ROOT), {})
        self.assertIn("Could not read the checks", log.getvalue())

    def test_the_inputs_cover_everything_the_apple_build_reads(self):
        outside = set()
        for name in ("project.yml", "scripts/verify-simulators.sh"):
            outside |= set(re.findall(r"\.\./\.\./([\w./-]+)", (ROOT / "apps/apple" / name).read_text()))
        self.assertTrue(outside)
        for path in outside | {"public/logo/favicon.ico", "tools/prepare-branding.py", ".github/workflows/mobile-verification.yml"}:
            self.assertTrue(any(path == p or path.startswith(p + "/") for p in mac_checks.INPUTS), path)
            self.assertTrue((ROOT / path).exists(), path)


class RetryTests(unittest.TestCase):
    """Only a job that never got a Mac is asked for again."""

    ended: ClassVar = {"conclusion": "failure", "event": "pull_request", "head_sha": "a" * 40, "run_attempt": 1,
             "head_repository": {"full_name": "owner/app"}, "repository": {"full_name": "owner/app"},
             "id": 42, "name": "Mobile verification", "workflow_id": 9, "head_branch": "topic", "pull_requests": [{"number": 7}]}
    testflight: ClassVar = {**ended, "name": "iPhone app to TestFlight", "event": "push", "head_branch": "main", "pull_requests": []}
    jobs = (refused("apple (iPhone)"), job("apple (iPad)", "success"), job("android", "success", label="ubuntu-24.04"), job("macs", "skipped", steps=0, runner=""))

    def reason(self, jobs=None, **changed):
        return mac_checks.keep_waiting({**self.ended, **changed}, self.jobs if jobs is None else jobs)

    def outdated(self, run, state="open", sha="a" * 40, newest=42):
        def github(path):
            return {"pulls/7": {"state": state, "head": {"sha": sha}},
                    "actions/workflows/9/runs?branch=main&per_page=1": {"workflow_runs": [{"id": newest}]}}[path]
        with patch.object(mac_checks, "github", github):
            return mac_checks.outdated(run)

    def test_a_refused_mac_is_asked_for_again(self):
        self.assertIsNone(self.reason())
        self.assertIsNone(self.reason(jobs=[refused("apple (iPhone)"), refused("apple (iPad)")]))
        self.assertIsNone(self.reason(run_attempt=mac_checks.ATTEMPTS - 1))

    def test_a_real_failure_is_never_run_again(self):
        self.assertIn("apple (iPad)", self.reason(jobs=[refused("apple (iPhone)"), job("apple (iPad)", "failure")]))
        self.assertIn("android", self.reason(jobs=[*self.jobs, job("android", "failure", label="ubuntu-24.04")]))
        self.assertIn("apple (iPad)", self.reason(jobs=[refused("apple (iPhone)"), job("apple (iPad)", "timed_out")]))
        # Stopped part-way on a Mac it did get.
        self.assertIn("apple (iPad)", self.reason(jobs=[refused("apple (iPhone)"), job("apple (iPad)", "cancelled")]))

    def test_nothing_is_asked_for_without_a_refused_mac(self):
        self.assertTrue(self.reason(jobs=[job("apple (iPhone)", "success")]))
        self.assertTrue(self.reason(jobs=[]))
        self.assertTrue(self.reason(jobs=[job("android", "cancelled", steps=0, runner="", label="ubuntu-24.04")]))

    def test_old_closed_or_outside_work_is_left_alone(self):
        self.assertIsNone(self.outdated(self.ended))
        self.assertIn("newer commit", self.outdated(self.ended, sha="b" * 40))
        self.assertIn("closed", self.outdated(self.ended, state="closed"))
        self.assertTrue(self.reason(conclusion="cancelled"))
        for change in ({"event": "push"}, {"pull_requests": []}, {"head_repository": {"full_name": "stranger/app"}}, {"head_repository": None}):
            self.assertTrue(self.outdated({**self.ended, **change}), change)

    def test_the_newest_testflight_build_is_asked_for_again(self):
        self.assertIsNone(self.outdated(self.testflight))
        self.assertIsNone(self.outdated({**self.testflight, "event": "workflow_dispatch"}))
        self.assertIsNone(self.reason(jobs=[refused("testflight"), job("ready", "success", label="ubuntu-24.04")]))
        self.assertIn("newer TestFlight build", self.outdated(self.testflight, newest=43))
        for change in ({"head_branch": "topic"}, {"name": "Android app (AAB)"}, {"head_repository": {"full_name": "stranger/app"}}):
            self.assertTrue(self.outdated({**self.testflight, **change}), change)
        # An upload that started on a Mac is never repeated by itself.
        self.assertIn("testflight", self.reason(jobs=[job("testflight", "failure")]))
        self.assertIn("testflight", self.reason(jobs=[job("testflight", "cancelled")]))

    def test_it_stops_asking_after_a_set_number_of_tries(self):
        self.assertIn(str(mac_checks.ATTEMPTS), self.reason(run_attempt=mac_checks.ATTEMPTS))
        self.assertLessEqual(mac_checks.ATTEMPTS, 16)

    def test_the_request_goes_to_the_finished_run_once(self):
        event = {"workflow_run": self.ended}
        calls = []

        def github(path, *, post=False):
            calls.append((path, post))
            return {"jobs": list(self.jobs)} if "/jobs" in path else {"state": "open", "head": {"sha": "a" * 40}}
        with patch.object(mac_checks, "github", github), patch.object(mac_checks, "report"):
            mac_checks.retry(event)
            self.assertEqual([c for c in calls if c[1]], [("actions/runs/42/rerun-failed-jobs", True)])
            calls.clear()
            mac_checks.retry({"workflow_run": {**event["workflow_run"], "pull_requests": []}})
            self.assertEqual([c for c in calls if c[1]], [])


class WorkflowTests(unittest.TestCase):
    def test_only_the_iphone_and_ipad_app_uses_a_mac(self):
        for path in WORKFLOWS.glob("*.yml"):
            macs = re.findall(r"^    runs-on: ((?:xcode|macos)\S*)", path.read_text(), re.MULTILINE)
            self.assertEqual(macs, ["xcode-27"] if path.name in ("mobile-verification.yml", "iphone-testflight.yml", "store-pictures.yml") else [], path.name)

    def test_the_mac_job_runs_the_families_that_still_need_one(self):
        workflow = (WORKFLOWS / "mobile-verification.yml").read_text()
        self.assertIn("run: python3 -m tools.mac_checks plan", workflow)
        self.assertIn("device: ${{ fromJSON(needs.macs.outputs.devices) }}", workflow)
        self.assertIn("if: github.event.repository.private == false && needs.macs.outputs.devices != '[]'", workflow)

    def test_the_retry_can_only_run_jobs_again(self):
        workflow = (WORKFLOWS / "mac-retry.yml").read_text()
        self.assertIn(f"workflows: [Mobile verification, {mac_checks.TESTFLIGHT}]", workflow)
        self.assertIn(f"name: {mac_checks.TESTFLIGHT}\n", (WORKFLOWS / "iphone-testflight.yml").read_text())
        self.assertIn("name: Mobile verification\n", (WORKFLOWS / "mobile-verification.yml").read_text())
        self.assertIn("permissions:\n  actions: write\n  contents: read\n  pull-requests: read\n", workflow)
        self.assertIn("github.event.repository.private == false", workflow)
        self.assertIn("persist-credentials: false", workflow)
        # It holds a token that can start jobs, so it never checks out or prints anything from the pull request.
        for forbidden in ("ref:", "secrets.", "id-token", "contents: write", "head_branch", "head.ref", "title"):
            self.assertNotIn(forbidden, workflow)
        for expression in re.findall(r"\$\{\{(.*?)\}\}", workflow):
            self.assertEqual(expression.strip(), "github.token")
        for action in re.findall(r"uses: (\S+)", workflow):
            self.assertRegex(action, r"^actions/[\w-]+@[a-f0-9]{40}$")

    def test_plan_reports_the_families_to_the_workflow(self):
        with tempfile.TemporaryDirectory() as scratch:
            out, notes = Path(scratch, "out"), Path(scratch, "notes")
            with (
                patch.dict("os.environ", {"GITHUB_OUTPUT": str(out), "GITHUB_STEP_SUMMARY": str(notes)}),
                patch.object(mac_checks, "reusable", return_value={"iPhone": "https://example.test/1"}),
                patch("builtins.print"),
            ):
                mac_checks.plan("HEAD")
            self.assertEqual(json.loads(out.read_text().strip().removeprefix("devices=")), ["iPad"])
            self.assertIn("https://example.test/1", notes.read_text())


if __name__ == "__main__":
    unittest.main()

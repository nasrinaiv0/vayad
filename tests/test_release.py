"""Synthetic release checks only. Never contacts Vercel or the repository."""
import json
import unittest
from pathlib import Path
from unittest.mock import Mock, patch

from tools.release_check import Blocked, check_head, check_status, main, verify_target

SHA = "a" * 40
PREVIEW = "vayad-123abc456-nasrinai-inc.vercel.app"


class ReleaseChecks(unittest.TestCase):
    def test_example_config_keeps_service_credentials_private_and_actions_off(self):
        example = (Path(__file__).resolve().parents[1] / ".env.example").read_text()
        entries = [line.split("=", 1) for line in example.splitlines() if line and not line.startswith("#")]
        settings = dict(entries)
        self.assertEqual(len(entries), len(settings), "Duplicate setting in environment template")
        self.assertEqual({name for name in settings if name.startswith(("VITE_", "NEXT_PUBLIC_"))},
                         {"NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY"})
        for service in ("DELETION", "MAILBOXES", "FOLLOW_UPS", "GMAIL_READING", "INVOICE_EMAIL"):
            self.assertEqual(settings.get(f"VAYAD_{service}_ENABLED"), "0", service)
        for key in (
            "PUBLIC_ORIGIN", "MAIL_STATE_KEY", "MAIL_CREDENTIAL_KEYS", "MAIL_CREDENTIAL_ACTIVE_KEY",
            "GMAIL_CLIENT_ID", "GMAIL_CLIENT_SECRET", "OUTLOOK_CLIENT_ID", "OUTLOOK_CLIENT_SECRET",
            "MAIL_DATABASE_URL", "MAILBOX_DATABASE_URL", "FOLLOW_UP_DATABASE_URL", "DELETION_DATABASE_URL",
            "STORE_DATABASE_URL", "INVOICE_EMAIL_FROM", "RESEND_API_KEY", "APPLE_TEAM_ID", "APPLE_KEY_ID",
            "APPLE_PRIVATE_KEY", "APPLE_GRANT_KEY",
        ):
            self.assertEqual(settings.get("VAYAD_" + key), "", key)

    def setUp(self):
        self.caps = {
            "mode": "draft-only", "verified_identity": True, "ai_assistant": True,
            "issuance": False, "payments_live": False, "email_live": False, "demo_fixtures": False,
            "voice_input": False, "document_scan": False, "premium_designs": False,
            "complete_drafts_configured": False, "draft_privacy_configured": False,
            "personal_summary_configured": False, "group_collection_sandbox_configured": False,
            "payment_portal_sandbox": False, "mail_connections_configured": False,
            "invoice_email_configured": False, "mailboxes_configured": False, "follow_ups_configured": False,
            "ai_designs_configured": True, "ai_backgrounds_configured": False, "message_apps": [],
        }
        self.data = {
            "health": {"status": "ok", "mode": "draft-only"},
            "capabilities": self.caps,
            "settings/status": {
                "capabilities": {**self.caps, "message_apps": []},
                "automation_mode": "preview-only",
                "ai_setup": {"designs": True, "help": True, "backgrounds": False},
                "providers": [
                    {"id": name, "connection_available": False, "kind": kind}
                    for name, kind in (("gmail", "email"), ("outlook", "email"), ("maya", "payment"), ("paymongo", "payment"))
                ],
            },
        }

    def production(self):
        data = json.loads(json.dumps(self.data))
        data["settings/status"]["ai_setup"]["backgrounds"] = True
        for caps in (data["capabilities"], data["settings/status"]["capabilities"]):
            caps["complete_drafts_configured"] = caps["ai_backgrounds_configured"] = True
        return data

    def test_production_saves_drafts_and_keeps_email_mailboxes_and_follow_ups_off(self):
        check_status("production", self.production())
        for key in ("invoice_email_configured", "mailboxes_configured", "follow_ups_configured", "draft_privacy_configured"):
            data = self.production()
            for caps in (data["capabilities"], data["settings/status"]["capabilities"]):
                caps[key] = True
            with self.subTest(key=key), self.assertRaises(Blocked):
                check_status("production", data)
        for stage, data in (("production", self.data), ("preview", self.production())):
            with self.subTest(stage=stage), self.assertRaises(Blocked):
                check_status(stage, data)

    def test_the_release_fixture_matches_the_capabilities_contract(self):
        contract = json.loads((Path(__file__).resolve().parents[1] / "contracts/openapi.json").read_text())
        fields = contract["components"]["schemas"]["Capabilities"]["properties"]
        self.assertEqual(set(self.caps), set(fields))

    def test_messaging_must_be_explicitly_off_in_both_responses(self):
        missing = object()
        for stage, good in (("preview", self.data), ("production", self.production())):
            check_status(stage, good)
            for endpoint in ("capabilities", "settings/status"):
                for value in (missing, None, "", False, 0, {}, ["sms"], ["telegram", "whatsapp"], ["unknown"]):
                    data = json.loads(json.dumps(good))
                    caps = data["capabilities"] if endpoint == "capabilities" else data[endpoint]["capabilities"]
                    if value is missing:
                        del caps["message_apps"]
                    else:
                        caps["message_apps"] = value
                    with self.subTest(stage=stage, endpoint=endpoint, value=value), self.assertRaises(Blocked):
                        check_status(stage, data)

    def test_the_owner_can_switch_backgrounds_off_in_production(self):
        data = self.production()
        for caps in (data["capabilities"], data["settings/status"]["capabilities"]):
            caps["ai_backgrounds_configured"] = False
        check_status("production", data)

    def test_consistent_locked_deployment(self):
        check_status("preview", self.data)
        verify_target("preview", PREVIEW)
        verify_target("production", "vayad.nasrinai.com")

    def test_reject_mixed_or_unsafe_flags(self):
        for key, value in (("issuance",True), ("premium_designs",True), ("verified_identity",False),
                           ("payments_live",0), ("demo_fixtures",True), ("mail_connections_configured",True)):
            with self.subTest(key=key):
                altered = json.loads(json.dumps(self.data))
                altered["capabilities"][key] = altered["settings/status"]["capabilities"][key] = value
                with self.assertRaises(Blocked):
                    check_status("preview", altered)
        self.data["settings/status"]["capabilities"]["ai_assistant"] = False
        with self.assertRaises(Blocked):
            check_status("preview", self.data)

    def test_reject_unexpected_ai_setup(self):
        for setup in (None, {}, {"designs": True, "help": True, "backgrounds": True},
                      {"designs": 1, "help": True, "backgrounds": False}):
            self.data["settings/status"]["ai_setup"] = setup
            with self.assertRaises(Blocked):
                check_status("preview", self.data)

    def test_no_alias_or_external_preview(self):
        for value in ("vayad.nasrinai.com", PREVIEW+".invalid", "user@"+PREVIEW,
                      "vayad-git-main-nasrinai-inc.vercel.app", "127.0.0.1"):
            with self.assertRaises(Blocked):
                verify_target("preview",value)

    @patch("tools.release_check.http.client.HTTPSConnection")
    @patch("tools.release_check.git")
    def test_remote_main_must_be_current_and_clean(self, git, connection):
        response = connection.return_value.getresponse.return_value
        response.status = 200
        response.headers.get_content_type.return_value = "application/json"
        response.read.return_value = json.dumps({"ref": "refs/heads/main", "object": {
            "type": "commit", "sha": SHA}}).encode()
        git.side_effect = [SHA, "", SHA+"\trefs/heads/main"]
        check_head(SHA)
        connection.assert_called_once_with("api.github.com", timeout=10)
        args, kwargs = connection.return_value.request.call_args
        self.assertEqual(args, ("GET", "/repos/nasrinaiv0/vayad/git/ref/heads/main"))
        self.assertNotIn("Authorization", kwargs["headers"])
        self.assertEqual(git.call_count, 2)
        for status, ref, kind, revision in ((302, "main", "commit", SHA), (200, "other", "commit", SHA),
                                            (200, "main", "tag", SHA), (200, "main", "commit", "b"*40)):
            response.status = status
            response.read.return_value = json.dumps({"ref": "refs/heads/"+ref, "object": {
                "type": kind, "sha": revision}}).encode()
            git.side_effect = [SHA, ""]
            with self.assertRaises(Blocked):
                check_head(SHA)
        connection.reset_mock()
        for values in (["b"*40], [SHA," M file"]):
            git.side_effect = values
            with self.assertRaises(Blocked):
                check_head(SHA)
        connection.assert_not_called()

    def test_reject_contradictory_or_incomplete_settings(self):
        for case in ("extra", "missing", "wrong", "connected", "duplicate", "nonboolean"):
            data = json.loads(json.dumps(self.data))
            settings = data["settings/status"]
            provider = settings["providers"][0]
            if case == "extra":
                settings["email_live"] = True
            elif case == "missing":
                del provider["kind"]
            elif case == "wrong":
                provider["kind"] = "payment"
            elif case == "connected":
                provider["connected"] = True
            elif case == "nonboolean":
                provider["connection_available"] = 0
            else:
                settings["providers"].append(provider)
            with self.subTest(case=case), self.assertRaises(Blocked):
                check_status("preview", data)

    @patch("tools.release_check.http.client.HTTPSConnection")
    def test_reject_duplicate_json_keys_and_nonfinite_values(self, connection):
        from tools.release_check import fetch
        response = connection.return_value.getresponse.return_value
        response.headers.get_content_type.return_value = "application/json"
        response.status = 200
        response.getheader.side_effect = {"X-Vayad-Revision":SHA, "Cache-Control":"no-store"}.get
        for payload in (b'{"issuance":true,"issuance":false}', b'{"v":{"id":"a","id":"b"}}', b'{"v":NaN}'):
            response.read.return_value = payload
            with self.subTest(payload=payload), self.assertRaises(Blocked):
                fetch(PREVIEW, "capabilities", SHA)

    @patch("tools.release_check.http.client.HTTPSConnection")
    def test_redirects_missing_sha_and_oversize_responses_are_rejected(self, connection):
        from tools.release_check import fetch
        response = connection.return_value.getresponse.return_value
        response.headers.get_content_type.return_value = "application/json"
        response.read.return_value = b"{}"
        for status, revision, body in ((302,SHA,b"{}"), (200,"b"*40,b"{}"), (200,SHA,b" " * 32769)):
            response.status = status
            response.getheader.side_effect = {"X-Vayad-Revision":revision,"Cache-Control":"no-store"}.get
            response.read.return_value = body
            with self.assertRaises(Blocked):
                fetch(PREVIEW, "health", SHA)
        self.assertEqual(connection.return_value.request.call_count, 3)

    def test_release_checks_the_owner_entry_even_when_all_api_checks_pass(self):
        shell = (f'<meta name="vayad-revision" content="{SHA}">'
                 '<script type="module" crossorigin src="/assets/index-a_B123.js"></script>'
                 '<div id="root"></div>').encode()

        def response(body, status=200, mime="text/html"):
            reply = Mock(status=status)
            reply.headers.get_content_type.return_value = mime
            reply.read.return_value = body
            return reply

        def run(home, owner):
            with (patch("sys.argv", ["release_check", "production", "vayad.nasrinai.com", SHA]),
                  patch("tools.release_check.check_head"),
                  patch("tools.release_check.fetch", side_effect=lambda host, path, sha: self.production()[path]),
                  patch("tools.release_check.http.client.HTTPSConnection") as connection,
                  patch("builtins.print") as output):
                client = connection.return_value
                client.getresponse.side_effect = [home, owner]
                main()
                self.assertEqual([call.args for call in client.request.call_args_list], [("GET", "/"), ("GET", "/owner")])
                for request in client.request.call_args_list:
                    self.assertNotIn("Authorization", request.kwargs["headers"])
                result = json.loads(output.call_args.args[0])
                self.assertIs(result["release_authorized"], False)
                self.assertEqual(result["owner_route"], "passed")

        for failure in (response(b"not found", 404), response(shell, 302), response(shell, mime="application/json"),
                        response(b"<html>Other app</html>"), response(shell.replace(SHA.encode(), b"b" * 40)),
                        response(shell.replace(b"/assets/", b"https://invalid.example/assets/")),
                        response(shell.replace(b"index-a_B123", b"index-other")), response(shell * 2),
                        response(shell + b" " * 65536)):
            with self.subTest(status=failure.status), self.assertRaisesRegex(SystemExit, "BLOCKED: .*/owner"):
                run(response(shell), failure)
        with self.assertRaisesRegex(SystemExit, "BLOCKED:"):
            run(response(b"old site"), response(shell))
        run(response(shell), response(shell))

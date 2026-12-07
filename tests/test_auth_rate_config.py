import io
import json
import unittest
from unittest.mock import call, patch

from tools import configure_auth_rate_limits as auth_rates

PROJECT = "abcdefghijklmnopqrst"
TOKEN = "fictional-management-token"
CURRENT = {
    "rate_limit_otp": 30, "rate_limit_verify": 5, "rate_limit_token_refresh": 150,
}
PROPOSED = {
    "rate_limit_otp": 10, "rate_limit_verify": 5, "rate_limit_token_refresh": 100,
}


class AuthRateConfigTests(unittest.TestCase):
    @patch.object(auth_rates, "request_limits", return_value=CURRENT)
    def test_default_only_reads_and_preserves_tighter_settings(self, request):
        self.assertEqual(auth_rates.configure(PROJECT, TOKEN, apply=False), (CURRENT, PROPOSED))
        request.assert_called_once_with(PROJECT, TOKEN)

    @patch.object(auth_rates, "request_limits", side_effect=[CURRENT, {}, PROPOSED])
    def test_apply_only_changes_needed_keys_and_verifies(self, request):
        self.assertEqual(auth_rates.configure(PROJECT, TOKEN, apply=True), (CURRENT, PROPOSED))
        self.assertEqual(request.call_args_list, [
            call(PROJECT, TOKEN),
            call(PROJECT, TOKEN, {"rate_limit_otp": 10, "rate_limit_token_refresh": 100}),
            call(PROJECT, TOKEN),
        ])

    @patch.object(auth_rates, "request_limits", return_value=PROPOSED)
    def test_apply_is_idempotent(self, request):
        self.assertEqual(auth_rates.configure(PROJECT, TOKEN, apply=True), (PROPOSED, PROPOSED))
        request.assert_called_once_with(PROJECT, TOKEN)

    @patch.object(auth_rates, "request_limits", side_effect=[CURRENT, {}, CURRENT])
    def test_apply_rejects_mismatched_read_back(self, request):
        with self.assertRaisesRegex(ValueError, "read-back"):
            auth_rates.configure(PROJECT, TOKEN, apply=True)

    @patch.object(auth_rates, "request_limits")
    def test_invalid_project_reference_is_rejected_before_network(self, request):
        with self.assertRaisesRegex(ValueError, "project reference"):
            auth_rates.configure("invalid/ref", TOKEN, apply=True)
        request.assert_not_called()

    @patch.object(auth_rates, "request_limits")
    def test_invalid_token_format_is_rejected_before_network(self, request):
        with self.assertRaisesRegex(ValueError, "credential format"):
            auth_rates.configure(PROJECT, "fictional\ntoken", apply=True)
        request.assert_not_called()

    @patch.object(auth_rates, "HTTPSConnection")
    def test_reads_only_supported_limits_from_provider(self, connect):
        response = io.BytesIO(json.dumps({**CURRENT, "smtp_pass": "ignored"}).encode())
        response.status = 200
        connect.return_value.getresponse.return_value = response
        self.assertEqual(auth_rates.request_limits(PROJECT, TOKEN), CURRENT)
        connect.assert_called_once_with("api.supabase.com", timeout=15)

    @patch.object(auth_rates, "HTTPSConnection")
    def test_http_error_does_not_print_response_or_redirect(self, connect):
        response = io.BytesIO(b"secret data should never be printed")
        response.status = 302
        connect.return_value.getresponse.return_value = response
        with self.assertRaisesRegex(ValueError, r"GET returned HTTP 302$"):
            auth_rates.request_limits(PROJECT, TOKEN)
        connect.return_value.request.assert_called_once()
        self.assertEqual(response.tell(), 0)

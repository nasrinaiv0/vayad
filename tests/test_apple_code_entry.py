"""The system supplies AutoFill and Paste. Six visual cells share one accessible input."""
import unittest
from pathlib import Path

FEATURES = Path(__file__).parents[1] / 'apps/apple/Vayad/Features'


class AppleCodeEntryTests(unittest.TestCase):
    def test_one_native_field_with_explicit_paste_only(self):
        source = (FEATURES / "SignInCode.swift").read_text()
        self.assertEqual(source.count('TextField('), 1)
        for native in ('.textContentType(.oneTimeCode)', '.keyboardType(.numberPad)',
                       'PasteButton(payloadType: String.self)', '.privacySensitive()', 'VerificationDigits()'):
            self.assertIn(native, source)
        self.assertNotRegex(source, r'UIPasteboard|NSPasteboard|UserDefaults|print\(|\.prefix\(Self\.length\)')
        self.assertIn('"/auth/v1/verify"', source)
        self.assertIn('"/auth/v1/otp"', source)

    def test_digits_keep_accessibility_and_respect_both_motion_switches(self):
        source = (FEATURES / "SignInCode.swift").read_text()
        for feature in ('accessibilityReduceMotion', 'vayad.reduceMotion', '.accessibilityHidden(true)',
                        '.allowsHitTesting(false)', '.animation(', '.accessibilityValue('):
            self.assertIn(feature, source)
        self.assertNotIn('.stroke(', source)

    def test_apple_google_and_email_remain_without_a_password_grant(self):
        screen = (FEATURES / "SignInView.swift").read_text()
        for entry in ("AppleSignIn(", "GoogleSignIn(", "Email me a sign-in code", '"/auth/v1/otp"'):
            self.assertIn(entry, screen)
        self.assertNotRegex(screen, r"(?i)password|SecureField")
        account = (FEATURES.parent / "Core/NativeAccount.swift").read_text()
        self.assertNotRegex(account, r"(?i)password")
        captures = (FEATURES.parents[1] / "scripts/reader_screens.py").read_text()
        self.assertNotIn("settings-password", captures)

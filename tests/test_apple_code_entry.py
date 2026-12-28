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

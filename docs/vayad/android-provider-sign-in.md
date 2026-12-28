# Android sign-in

Codex · PR #66, starting at 8b93ba8a. The installed client hides both providers, blocks the sign-in method and has no browser return route. Tests currently enforce that exclusion. Change the native shell, sign-in gate and smoke tests together. Keep web behavior and existing-only deletion unchanged. Require external browser authorization, an exact app callback and a short-lived single-use PKCE verifier in protected storage. Test provider selection, cancellation, replay, an interrupted launch, secure storage and account verification on synthetic data before a separate device rehearsal. No live authentication settings or signing changes.

## Release checks

Allow the exact production callback `com.nasrinai.vayad://signed-in` in the approved Supabase project. The debug identifier is different. Do not use a wildcard. Confirm native Apple and Google completion on iOS too. The Android browser opens the fixed provider endpoint with an S256 challenge. The pending verifier is stored encrypted, expires after ten minutes and is consumed once. Only the matching signed-in callback can supply a code. No session tokens belong in the URL. Confirm cold launch, warm resume, cancellation, wrong apps, account switching, network loss, email fallback, secure-storage failure, logout and deletion on a release-like device before enabling distribution.

The welcome screen now offers sign-in only. Terms, privacy, support and deletion instructions remain public. Synthetic fixtures are for isolated tests. No guest, reviewer account or password path belongs in the shipping app. Keep signing secrets and third-party mailbox credentials separate from account authentication.

## Android layout

On a separating hinge, WindowManager constrains the current WebView to the larger clear pane, preferring the reading side or top if tied. A flat posture uses the full window. Verify a live invoice, open keyboard, consent, account sheet, message draft and five tabs while folding, unfolding, resizing split screen and rotating. Test TalkBack, system text scaling and device magnification. The document viewport stays fixed. The workflow map fits again on resize or edits and keeps explicit diagram controls. The native tests cover geometry. Browser tests use a synthetic bridge. Neither verifies a physical hinge.

Use apps/web/tests/android-provider.spec.ts, android-layout.spec.ts, local-entry.spec.ts and session-validity.spec.ts plus apps/android/scripts/verify.sh. Repeat the account and provider cases on an authorized device with real service configuration. Assistant requests in the tests are simulated. No live provider credentials or private invoice data are used.

# Guest invoice and Apple unlock implementation plan

> Execute in order with Superpowers executing-plans. Check off each verified step.

**Goal** — Let a first-time visitor make one real Standard PDF and let a returning user choose Apple's device passcode directly.

**Architecture** — Separate guest form and bounded public contract. Keep the existing verified workspace and subscription checks intact. Reuse service calculations, PDF renderer and client file destinations. Keep the two Apple lock screens on one LocalAuthentication implementation.

**Stack** — SwiftUI and Security, FastAPI and PostgreSQL, TypeScript and React, Android's existing file bridge.

**Spec** — [Owner choices and limits](../specs/2026-12-28-guest-invoice-and-unlock.md)

## Constraints and review

Codex starts on `7faf1e19`. No new dependencies. Use private disposable databases, synthetic test data and unsigned simulator builds. Verify that no guest record contains identities or amounts, that one claim wins concurrent edits, that failed saves can resume, that an old Apple reply cannot unlock a newer lock and that larger text fits. A merge would deploy the site, produce a signed Android bundle and upload a signed iPhone app to TestFlight. Production migration, merge and store submission are separate owner decisions.

## Work

- [ ] **Apple device lock**. Add failing coverage in `tests/test_apple_settings.py`, `VayadTests` and `VayadPublicTests/ReaderTests.swift`. Update `Core/DeviceAppLock.swift`, `Features/LockPage.swift` and `Features/UnlockView.swift`. Assert that cancellation and backgrounding close access and only Apple checks the passcode. Run Python checks, Swift parse and hosted simulator tests.
- [x] **Guest service**. Add failing public route, decimal, PDF, negative authorization and concurrent receipt tests. Implement `services/api/guest_invoice.py`, two explicitly allowed public POSTs, migration and isolated checks. Rebuild the API schema and client types. Exercise clean and upgrade PostgreSQL installs, permissions, contention, retries and export rejection.
- [ ] **Native invoice**. Test the isolated form and delivery state in `VayadTests`. Update `WelcomeView.swift`, add the guest form and typed API transport. Test Save to Files, dismissal, single use, compact and large type, and cold start on iPhone and iPad. User data must never enter a signed-in workspace.
- [ ] **Web and Android**. Add a focused Playwright journey including a real PDF, failed save, inaccessible storage, concurrent tabs, sign-in and Back. Update `features/landing/Welcome.tsx`, use the typed API and download bridge. Check Chromium, Firefox, WebKit and Android.
- [ ] **Release**. Refresh instructions and handoff records with each change. Verify contract generation, server and UI suites, repository checks, builds, audits and exact PR checks. Inspect available native and mobile captures. Keep credentials out of git. Record remaining physical-device and approval steps.
## 28 December addendum · optional review access

The owner will configure the admin email in Vercel and wants email-only tester entry. Codex will bind that invitation to an isolated, operator-provisioned review identity. The supplied email is never the login target. Keep both server variables empty by default. Retain signed session, MFA, workspace and annual entitlement checks. Offer **Not now** to use the standard one-PDF flow. Use synthetic tests for the public endpoint, denial, expiry, logout, skip and device cancellation before publishing a review checkpoint. No live account or provider change accompanies the code.

## Developer console correction

The owner requested the dedicated site path /owner for app-wide management. Codex will separate it from the invoicing shell, protect each opening with a fresh Supabase authenticator challenge, keep authorization in the existing owner-only RPCs, and move the old embedded entry behind the same boundary. Verify denial, stale sessions, challenge failure, reload, role loss, lock, mobile layouts, real provider status and the existing management actions using isolated test accounts. No account provisioning, deployment or live changes.

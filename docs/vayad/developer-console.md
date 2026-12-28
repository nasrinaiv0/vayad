# Vayad developer console

The web console lives at **https://vayad.nasrinai.com/owner** after the release of [PR #68](https://github.com/nasrinaiv0/vayad/pull/68). The Vercel rewrite serves the application shell. The web entry point selects a separate React root for this path and its trailing slash variant. The Settings shortcut and the old `/#settings/console` route both lead to this gate. The main app, guest entry, invoice editor and bottom navigation do not mount here.

## Access

1. Use an existing, individual, confirmed developer account. An authorized database operator must independently verify the account UUID and provision it in `vayad_private.console_owners` through the established private process. No UI action grants this role. Keep the reviewer identity and all customer accounts outside this table.
2. Enroll an authenticator in Vayad under [Two-factor authentication](https://vayad.nasrinai.com/#settings/mfa). Store any recovery material privately. If the owner has no enrolled authenticator the console offers the enrollment link and shows no dashboard.
3. Open `/owner`. Sign in with your existing password or email code. An existing session can skip this first step. Select an enrolled authenticator if you have more than one, then enter its current six-digit code. Email alone cannot open the console.
4. **Lock** removes the dashboard and requires another code. **Sign out** ends the app sign-in and returns to the console sign-in screen. Sign out on shared machines.

The browser loads the dashboard only after a fresh Supabase TOTP challenge, a matching account and token, AAL2 and a successful access check. No unlock flag persists across reloads. The browser locks after 15 minutes, on leaving the page or after a session change. It rechecks access on focus and once a minute. Access failures close the dashboard. The SQL authorization boundary is the existing live authenticated owner session and AAL2 check on every protected RPC. The fresh challenge on each visit and 15-minute screen lock are additional browser controls. Locking the screen does not revoke a Supabase session. Remove the owner role through private administration and revoke sessions if an account or device is compromised.

## Maintenance

- **Overview** shows total accounts, privacy work awaiting action, AI requests over 24 hours, service configuration and recent changes. Use **Check again** to refresh service availability. These are application capabilities. Check provider monitoring separately for end-to-end delivery and outages.
- **Accounts** supports search and changes to complimentary Premium access. Adding access does not create a store purchase or cancel a paid subscription.
- **Reviewer access** appears in Overview and Accounts after the review migration. It controls the isolated test workspace. Turning it off stops new reviewer entry and pauses its complimentary benefit. Turning it back on preserves the original expiry. It does not disable Standard guest PDFs or end existing Auth sessions. Follow the [operator setup](guest-invoice.md#operator-setup-before-an-approved-release). Neither the invitation email nor the test identity grants console access.
- **AI** manages template generation, backgrounds and assistance, with review of reported answers. Provider configuration and charges are separate.
- **Privacy** supports triage, holds, status changes and communications tracking. This is not an erasure worker. Coordinate the separate recovery and deletion changes in PR #70 before releasing those workflows.
- **History** lists recorded changes. Refresh after conflicts to see the latest saved state.

## Deployment and verification

The route needs no new role, key or migration. Confirm the existing owner, MFA, privacy and AI migrations are present. For the combined PR apply approved missing migrations in sequence after rehearsing the upgrade, including `20261228013000_guest_invoice.sql`, `20261228020000_guest_year.sql` and `20261228023000_review_access.sql`. Follow the [database runbook](guest-invoice.md#database-release-and-recovery). Leave both reviewer variables unset until the separate invitation setup is complete. No production owner was added by this change.

- Run `npm run build` and `npm run test:browser -- --browser=all owner-console.spec.ts --workers=3`. Run `supabase/tests/owner-console.sql` on the isolated fixture database only. Browser tests use simulated Auth and RPCs.
- After an approved deployment, verify both URL forms, private no-store and noindex headers, signed-out entry, the legacy route, ordinary-account denial, a wrong code, a fresh authenticator code, lock, reload, session expiry and role removal on controlled accounts. Confirm there are no console reads before authorization. Never attach live screen captures, user identifiers or codes to public checks.
- If access must be suspended, remove the affected private role and revoke the associated sessions. A route rollback alone cannot revoke database access. Roll back the web deployment independently of additive database objects and preserve history.

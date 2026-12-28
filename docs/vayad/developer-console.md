# Vayad developer console

The web console lives at **https://vayad.nasrinai.com/owner** after the release of [PR #68](https://github.com/nasrinaiv0/vayad/pull/68). The Vercel rewrite serves the application shell. The web entry point selects a separate React root for this path and its trailing slash variant. The Settings shortcut and the old `/#settings/console` route both lead to this gate. The main app, invoice editor and bottom navigation do not mount here.

## Access

1. Use an existing, individual, confirmed developer account. An authorized database operator must independently verify the account UUID and provision it in `vayad_private.console_owners` through the established private process. No UI action grants this role. Keep customer accounts outside this table.
2. Enroll an authenticator in Vayad under [Two-factor authentication](https://vayad.nasrinai.com/#settings/mfa). Store any recovery material privately. If the owner has no enrolled authenticator the console offers the enrollment link and shows no dashboard.
3. Open `/owner`. Enter the email address of your existing account, choose **Email me a code** and enter the code you receive. The console cannot create accounts. Choose **Change email** to correct the address or request another code. An existing session can skip this first step. Select an enrolled authenticator if you have more than one, then enter its current six-digit code. Email alone cannot open the console.
4. **Lock** removes the dashboard and requires another code. **Sign out** ends the app sign-in and returns to the console sign-in screen. Sign out on shared machines.

The browser loads the dashboard only after a fresh Supabase TOTP challenge, a matching account and token, AAL2 and a successful access check. No unlock flag persists across reloads. The browser locks after 15 minutes, on leaving the page or after a session change. It rechecks access on focus and once a minute. Access failures close the dashboard. The SQL authorization boundary is the existing live authenticated owner session and AAL2 check on every protected RPC. The fresh challenge on each visit and 15-minute screen lock are additional browser controls. Locking the screen does not revoke a Supabase session. Remove the owner role through private administration and revoke sessions if an account or device is compromised.

## Maintenance

- **Overview** shows total accounts, privacy work awaiting action, AI requests over 24 hours, service configuration and recent changes. Use **Check again** to refresh service availability. These are application capabilities. Check provider monitoring separately for end-to-end delivery and outages.
- **Accounts** supports search and changes to complimentary Premium access. Adding access does not create a store purchase or cancel a paid subscription.
- **AI** manages template generation, backgrounds and assistance, with review of reported answers. Provider configuration and charges are separate.
- **Privacy** supports triage, holds, status changes and communications tracking. This is not an erasure worker. Coordinate the separate recovery and deletion changes in PR #70 before releasing those workflows.
- **History** lists recorded changes. Refresh after conflicts to see the latest saved state.

## Deployment and verification

The route needs no new role, key or migration. Confirm the existing owner, MFA, privacy and AI migrations are present. No production owner was added by this change.

- Run `npm run build` and `npm run test:browser -- --browser=all owner-console.spec.ts --workers=3`. Run `supabase/tests/owner-console.sql` on the isolated fixture database only. Browser tests use simulated Auth and RPCs.
- After an approved deployment, verify both URL forms, private no-store and noindex headers, signed-out entry, the legacy route, ordinary-account denial, a wrong code, a fresh authenticator code, lock, reload, session expiry and role removal on controlled accounts. Confirm there are no console reads before authorization. Never attach live screen captures, user identifiers or codes to public checks.
- If access must be suspended, remove the affected private role and revoke the associated sessions. A route rollback alone cannot revoke database access. Roll back the web deployment independently of additive database objects and preserve history.

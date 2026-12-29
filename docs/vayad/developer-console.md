# Vayad developer console

The web console lives at **https://vayad.nasrinai.com/owner** after the release of [PR #68](https://github.com/nasrinaiv0/vayad/pull/68). The Vercel rewrite serves the application shell. The web entry point selects a separate React root for this path and its trailing slash variant. The Settings shortcut and the old `/#settings/console` route both lead to this gate. The main app, invoice editor and bottom navigation do not mount here.

## Access

1. Use an existing, individual, confirmed developer account. An authorized database operator must independently verify the account UUID and provision it in `vayad_private.console_owners` through the established private process. No UI action grants this role. Keep customer accounts outside this table.
2. Enroll an authenticator in Vayad under [Two-factor authentication](https://vayad.nasrinai.com/#settings/mfa). Store any recovery material privately. If the owner has no enrolled authenticator the console offers the enrollment link and shows no dashboard.
3. Open `/owner`. Enter the email address of your existing account, choose **Email me a code** and enter the code you receive. The console cannot create accounts. Choose **Change email** to correct the address or request another code. An existing session can skip this first step. Select an enrolled authenticator if you have more than one, then enter its current six-digit code. Email alone cannot open the console.
4. **Lock** removes the dashboard and requires another code. **Sign out** ends the app sign-in and returns to the console sign-in screen. Sign out on shared machines.

The browser loads the dashboard only after a fresh Supabase TOTP challenge, a matching account and token, AAL2 and a successful access check. No unlock flag persists across reloads. The browser locks after 15 minutes, on leaving the page or after a session change. It rechecks access on focus and once a minute. Access failures close the dashboard. The SQL authorization boundary is the existing live authenticated owner session and AAL2 check on every protected RPC. The fresh challenge on each visit and 15-minute screen lock are additional browser controls. Locking the screen does not revoke a Supabase session. Remove the owner role through private administration and revoke sessions if an account or device is compromised.

## Store review

Use the [dedicated account procedure](store-review-access.md) after deployment. Keep reviewers outside the owner list. Only the developer uses this console. Verify store purchases separately with an account that has no complimentary grant.

## Maintenance

- **Overview** shows total accounts, privacy work awaiting action, AI requests over 24 hours, service configuration and recent changes. Use **Check again** to refresh service availability. These are application capabilities. Check provider monitoring separately for end-to-end delivery and outages.
- **Accounts** shows active Premium and seven-day expiry counts. Search by email, open a user and inspect their term, dates and current access. Grant or extend complimentary Premium by a month or year, or end it immediately. The database rechecks the current state and caps grants at three years ahead. External and unclassified records are read-only. Handle renewals, cancellations and refunds through the original billing provider. A future billing writer must keep its own receipts and reset console_grant to false on any conversion.
- **Releases** supports Web, Android, iPhone, iPad and Mac. Select an exact app version or leave it blank for every compatible version. Pick an announcement, maintenance notice or update, enter up to 240 characters of plain text, review the audience, then publish. Withdraw the notice to clear it. Edits are revision checked. Publishing replaces the platform’s previous notice. History records actor, platform, action and audience. Notices are advisory and do not install code, block users or trigger billing.
- Only clients with the notice reader show notices, on the next signed-in Home load. The Apple reader ships separately in #69. Web and the packaged Android app use the project version. Keep it synchronized with Android versionName. A reader skips malformed data and stays usable during an outage. Older clients cannot be remotely upgraded.
- **AI** manages template generation, backgrounds and assistance, with review of reported answers. Provider configuration and charges are separate.
- **Privacy** supports triage, holds, status changes and communications tracking. This is not an erasure worker. Coordinate the separate recovery and deletion changes in PR #70 before releasing those workflows.
- **History** lists recorded changes. Refresh after conflicts to see the latest saved state.

## Deployment and verification

Use the reviewed forward migration `20261229101500_owner_releases.sql` for release notices, subscription details and protection of external entitlements. No new operator role or key is required. Confirm the existing owner, MFA, privacy and AI migrations are present. No production owner was added by this change.

- Run `npm run build` and `npm run test:browser -- --browser=all owner-console.spec.ts --workers=3`. Run `supabase/tests/owner-console.sql` and `supabase/tests/owner-releases.sql` on the isolated fixture database only. Browser tests use simulated Auth and RPCs.
- After an approved deployment, verify both URL forms, private no-store and noindex headers, signed-out entry, the legacy route, ordinary-account denial, a wrong code, a fresh authenticator code, lock, reload, session expiry and role removal on controlled accounts. Confirm there are no console reads before authorization. Never attach live screen captures, user identifiers or codes to public checks.
- If access must be suspended, remove the affected private role and revoke the associated sessions. A route rollback alone cannot revoke database access. Roll back the web deployment independently of additive database objects and preserve history.

# Subscription rollout and recovery

**30 December 2026 · Candidate for review. Commercial checkout is off.** Keep both stores closed until the owner approves each step and the [signed checkout matrix](play-billing-sandbox.md#release-acceptance-record--29-december-2026) passes. This guide covers Vayad Premium purchases. Client invoice collections use a separate system.

## Before any change

1. Record the checked commit, green checks, current production deployment, database migration list and last known restorable backup. Verify the backup in isolation. An earlier rehearsal with synthetic data cannot restore production.
2. Compare the [hash manifest](../../supabase/operations/migrations.sha256) with the approved files. From `20261227090000_follow_up_invoice`, apply these in order after approval.

   | Migration | Purpose |
   | --- | --- |
   | `20261228030000_account_recovery.sql` | Account recovery and removal |
   | `20261229101500_owner_releases.sql` | Owner controls and notices |
   | `20261230030000_store_subscriptions.sql` | Private store receipts, access and account export |
   | `20261230031500_follow_up_delivery.sql` | Personal reminder delivery safeguards |

3. Use the [controlled release procedure](controlled-release.md) and verify the preflight and draft release checks. Rehearse the clean install and upgrade using the CX13 workflow. Its fixture scripts, generated role password, synthetic users and cleanup are only for a disposable cluster. Never run them on production.
4. Keep live switches at zero. A merge deploys the web app and API, can sign and upload the iOS build to TestFlight and can build a signed Android bundle. Obtain approval first. Use [store test builds](store-test-builds.md) and separate ordinary accounts for test purchases and review. Verify that no test purchase grants real access. Record build numbers and actual results without receipts or identities.

## Private configuration

Use the server environment only. Provision the product identifiers and server credentials in [the test build guide](store-test-builds.md) for the actual stores. Keep keys, receipt identifiers, tokens and device credentials out of builds, tickets, logs and this repository. No variable needs a client prefix.

| Setting | Value and check |
| --- | --- |
| `VAYAD_STORE_DATABASE_URL` | Dedicated login `vayad_store_login` with LOGIN and NOINHERIT, no elevated flags, object ownership or other memberships. Give only `GRANT vayad_store_runner TO vayad_store_login WITH ADMIN FALSE, INHERIT FALSE, SET TRUE`. Use a direct or supported pooler URI with the proper database, host and login. The worker verifies the role, selects it per transaction and requires TLS with hostname and CA verification. |
| `VAYAD_STORE_BINDING_KEY` | Standard base64 of 32 random bytes. Used to bind store accounts, receipt references and event IDs. |
| `VAYAD_STORE_ENCRYPTION_KEY` | Standard base64 of a different 32 random bytes. Used for authenticated encryption of the identifiers needed to read subscription status. |
| `VAYAD_STORE_APPLE_APP_ID` | The numeric Apple ID of the app, separate from its bundle ID and subscription group. Confirm the Apple root certificate and server key. Allow outbound status and certificate checks. |
| `VAYAD_STORE_PLAY_PUSH_EMAIL` | Dedicated Google Pub/Sub push service account. Keep it separate from the Android Publisher service account and restrict token issuance to the intended push service. |
| `VAYAD_STORE_PLAY_SUBSCRIPTION` | Full name of the authenticated push subscription, in the form `projects/<project>/subscriptions/<subscription>`. |
| `CRON_SECRET` | Existing private Vercel scheduler secret, 32 to 128 URL-safe letters, digits, hyphens or underscores. Verify the authentication header and invocation logs without printing the secret. |

Keep both live keys stable, separate from `VAYAD_STORE_TEST_KEY` and backed up in restricted secret storage. Losing one can prevent restore or rechecks. Changing a key requires a separately rehearsed data migration. The server reserves each platform's test UUIDs from commercial checkout even if the test switch is off.

## Verify before opening sales

- Configure [Apple server notifications V2](https://developer.apple.com/documentation/appstoreservernotifications) at `https://vayad.nasrinai.com/api/v1/store/notifications/apple`. The production channel checks the signed payload, environment, bundle and app. It reads current subscription status from Apple and verifies signed transaction and renewal details.
- Configure [Google Play real-time developer notifications](https://developer.android.com/google/play/billing/rtdn-reference) with a wrapped, [authenticated Pub/Sub push](https://cloud.google.com/pubsub/docs/authenticate-push-subscriptions). Set both endpoint and OIDC audience to `https://vayad.nasrinai.com/api/v1/store/notifications/play`. Check the Google issuer, signing keys, verified push account, subscription and package. The server rereads the purchase from Android Publisher.
- Only with approval, enable `VAYAD_APPLE_LIVE_VERIFICATION` or `VAYAD_PLAY_LIVE_VERIFICATION` for the chosen store on Vercel production. Leave its `LIVE_CHECKOUT` switch off. Redeploy under the approved release procedure. Confirm restore is offered, new purchases are unavailable, unsigned notices are rejected and provider test notifications succeed without a grant. Confirm the catalog behaves correctly for suspended, Premium, test and ordinary accounts.
- Vercel calls `GET /api/v1/store/internal/reconcile` every five minutes with scheduler authentication. It checks both enabled providers, with a maximum of 12 leases per invocation and a time check before starting another. Monitor failures, oldest due item and pending acknowledgments. Verify capacity against the actual queue before growth. A healthy endpoint with no enabled providers proves only scheduler connectivity.
- After signed-track tests, agreements, data disclosures, review credentials and separate commercial approval, enable only the intended `VAYAD_APPLE_LIVE_CHECKOUT` or `VAYAD_PLAY_LIVE_CHECKOUT` switch. Verify localized price, billing period, renewal and legal links, interruption, restore, changed identity, cancellation, expiry, grace, refund and revocation. Record which checks used fixtures, test tracks and production separately. A real charge requires separate authorization.

## Recovery and privacy

A signed notice starts a fresh status read. Only a server-confirmed result bound to the account can change access. Duplicate events, stale reads and replaced Play tokens cannot overwrite newer results. Cancellation usually keeps the remaining paid time. Revocation or expiry removes access unless another active store receipt applies. Apple and Google handle refunds and cancellations. The owner console cannot modify a store subscription.

Play acknowledgment follows the durable receipt transaction. An interrupted confirmation leaves work for restore or reconciliation. Active receipts are due by expiry or 12 hours, whichever comes first. Inactive receipts are normally checked daily until 60 days after expiry. Failures back off up to six hours. A failure never extends a grant. Confirm provider delivery retries and alerts for 401, 400 and 503 responses and investigate missing notices. Never insert a grant manually as a substitute for confirmation.

To pause sales, turn off the affected checkout switch and redeploy. Leave verification, notification endpoints and reconciliation available for existing customers. Check pending purchases, including sheets already open. If a deployment is faulty, prefer a compatible roll-forward. An older build without the worker cannot maintain active receipts. Record a recovery route for outstanding purchases before rollback. Keep the forward migrations and original keys in place. Do not drop receipt data or reverse a migration to disable sales.

Account downloads contain plan and status details only. The cleanup poll removes event deduplication entries older than 45 days in batches. Account erasure removes the linked private subscription rows. Deletion never cancels billing with a store. Use [the recovery guide](account-recovery-handoff.md) for data removal, retention and provider revocation.

# Remaining non-payment Settings work

Codex continues the owner-authorized Settings work on draft PR #15 from `d05810a6c21c8a4f10e76b0490f25c524a3849ca`. Payment connections remain pending. The payment webhook, ledger, and related code are outside this change.

## Scope and checks

- Add private recurring draft schedules and a durable PostgreSQL runner. Reuse saved personal draft amounts and their ownership rules. The runner creates copies for review and records successful runs. Cancelling a rule preserves generated drafts and their history. The runner performs no tax issuance, payment collection, client outreach, or transfers.
- Add a signed-in personal records export backed by the existing permissions and explicit field selection. Include personal drafts, clients, schedules, run history and privacy requests. Bound download size and preserve the existing privacy review channel for wider requests.
- Implement native device authentication and unlock for Vayad. Bring current policy draft content into Apple Settings through the existing public read-only API. Keep native runtime and accessibility validation open until an authorized Apple environment is available.
- Match Gmail and Microsoft Graph requests to current provider documentation and make uncertain send results safe to review. Keep live sending disabled pending onboarding and runtime verification.
- Verify production prerequisites for remaining provider, legal and operational work. Keep rollout, privacy-request fulfillment, production schema changes and application releases subject to the approved gates.

## Recurring drafts rollout

After the migration is approved and applied to staging, schedule `select vayad_private.run_recurring_draft_rules()` once a minute using the existing PostgreSQL scheduler and an authorized role with `vayad_worker` access. Supabase Cron can invoke database functions without adding an HTTP route. A browser session cannot invoke the runner. Confirm the heartbeat, one-copy-per-occurrence behavior after retries, and pause/cancel with fictional drafts before activating the job for a real environment. Disable the job first during recovery and retain existing drafts and schedule records. The migration itself installs no scheduler and sends no messages. [Supabase Cron](https://supabase.com/docs/guides/cron)

Reconcile Supabase migration history and verify a backup restore before a hosted rollout. Both migrations are additive and create their indexes on new tables. They create foreign keys to the existing user and draft tables, which can briefly conflict with writes during the migration. Test lock timing, user counts and existing draft totals in staging before applying to a live workspace. Keep existing draft, client and invoice tables available to older clients during recovery. [Production baseline and release gates](settings-production-readiness.md)

## Implementation verification

- PostgreSQL 17.12 passed all eight database fixtures on a fresh install and an upgrade with existing draft data. Concurrent workers created one draft and one history row for the same occurrence. The checks exercised exact prices, month-end cadence, ownership, MFA, pause, cancellation and export limits.
- Parsed all five changed Swift files on Linux. Xcode build, device authentication, app-switcher shielding and native accessibility checks remain open.
- `202612070006_recurring_drafts.sql` SHA-256 `e9ed6d15d8609389f30b2b309e267e07142e920a86a11a4cd52844f64fe70540`
- `202612070007_personal_records_export.sql` SHA-256 `2925129f2d46e78b7b326312ae28c3fce794743a23dd4216cb9c23b79b839713`

## Email adapters and launch work

- Gmail uses send-only delegated scope, Google offline access and an RFC 2822 `raw` message. An acknowledgement requires the documented Gmail message identifier. [Google OAuth](https://developers.google.com/identity/protocols/oauth2/web-server) · [Gmail send methods](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/send)
- Outlook uses delegated `Mail.Send`, the `offline_access` scope, and a Graph `202 Accepted` acknowledgement. Uncertain outcomes from either provider go to review. The fixture tests do not call a real mailbox. The OAuth app registrations, credentials, durable token vault, and managed transport verification are still needed before live email. [Microsoft OAuth](https://learn.microsoft.com/en-us/entra/identity-platform/v2-oauth2-auth-code-flow) · [Microsoft Graph sendMail](https://learn.microsoft.com/en-us/graph/api/user-sendmail?view=graph-rest-1.0)
- Remote push still needs approved sender infrastructure, platform credentials and device delivery checks. Final account deletion still requires an approved operator process and retained-record rules. Philippine tax invoice issuance and public legal policy approval remain subject to qualified review. The web and Apple clients display `2026-12-07-review.2` as a draft.

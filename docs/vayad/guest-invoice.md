# One Standard invoice before sign-in

On 28 December 2026 the owner chose one Standard PDF per installation or browser profile. All other invoice creation and editing still needs sign-in. See the [design](../superpowers/specs/2026-12-28-guest-invoice-and-unlock.md), [plan](../superpowers/plans/2026-12-28-guest-invoice-and-unlock.md) and [PR #68](https://github.com/nasrinaiv0/vayad/pull/68). The guest option lives behind an enabled App Lock.

## Data and product limits

The blank form takes sender and client names, an invoice number, an issue date, terms, currency, percentage tax and up to ten items. Review sends these fields for the existing server calculation. Edit or abandon it without spending the download. Generating a valid PDF consumes the allowance. If a save dialog closes, save the same file again while the page stays open. A lost response can be retried with the same invoice. A changed request that races a successful download returns 409. Do not call a browser download a completed disk write.

The form and PDF stay in memory. Only a random installation identifier and a used marker can persist on the client. No anonymous account, sign-in tokens, contact lookup, saved invoice, premium design, archive, AI, automation, payment, send or share API is involved. Signing in starts a separate workspace. An externally saved file is under the user's control. A person who clears app storage or changes browser profile can get a new anonymous allowance. This is a convenience limit per installation. Do not fingerprint users or treat the random key as identity or proof of payment.

## Public service

Both POSTs reject account and workspace headers, query parameters and fields outside their request schema. They share the public request controls of 60 starts per address per minute and four simultaneous calls per process. The JSON limit is 16 KiB. These local controls cannot enforce a global traffic limit across server instances. Follow the existing traffic controls at the edge and monitor response codes without logging input, keys or PDFs.

- `/api/v1/guest/review` returns only the calculated due date and totals.
- `/api/v1/guest/invoice.pdf` accepts a random UUIDv4 and the reviewed input. It supports only Standard portrait. The API returns 503 if receipt storage is unavailable. A successful response is a PDF attachment. An exception during rendering rolls back the claim.
- `vayad_private.guest_pdf_receipts` stores a 32-byte digest of the installation key, a 32-byte document HMAC keyed by that random value and a timestamp. No invoice text, user ID, PDF or secret goes into this table. Each claim clears up to 32 receipts older than 30 days. Cleanup is traffic-driven, so this is an eligibility threshold, not a guaranteed erasure deadline. The client continues to honor the used marker. A repeated matching document is safe to regenerate while the receipt exists.
- Only the service role `vayad_draft_api` receives execute on `vayad_private.claim_guest_pdf(bytea,bytea)`. The table has RLS and no direct client or API grants. The function runs with a fixed empty search path. Never add this helper to a public RPC list.

## Database release and recovery

Codex owns migration `20261228013000_guest_invoice.sql` after `20261227090000_follow_up_invoice.sql`. SHA-256 is `017b8e7b7979afb4dcbce0882700e1526e524d53d0f4ba3daa7be7ccad4be680`. It creates a new private table, index and function transactionally. No data conversion, backfill, credential, new dependency or user grant. Older clients continue to work. Apply once through migration history. Do not replay DDL after a successful migration.

1. Reconcile deployed history, the approved commit, `sha256sum -c supabase/operations/migrations.sha256` and `python tools/verify_cx13_migrations.py`. Resolve drift before proceeding. Record a current backup, restoration test and point-in-time recovery reference with the operator. Keep this information outside the public repository.
2. Rehearse clean and upgrade paths with `.github/workflows/cx13-forward-migration.yml`. Run `supabase/tests/guest-invoice.sql` only on empty fixtures. `python -m tools.verify_guest_invoice` writes synthetic receipts only on the local snapshot named `vayad_snapshot_rehearsal`. Never point tests at production.
3. After explicit owner approval, apply just the missing approved migration to the intended database before the app merge. Confirm both GUEST rows in the metadata preflight, object definitions, RLS, ACLs and on-record checksum. No live writes were performed during development. A presence check cannot certify definitions or the readiness of unrelated stages.
4. If the transaction aborts, inspect the error and schema before retry. After commit, prefer a forward fix. Keep the additive private objects and receipts when reverting an app deployment. Revoking only the service function stops new downloads in an emergency and requires an authorized database change. Never drop receipts or restore over unrelated user data to roll back this feature.
5. A separately approved merge deploys the website, triggers an iOS TestFlight upload and produces a signed Android bundle. Check the installed versions and actual file destinations with synthetic data. Store release, real mail, payments and submission need separate approval.

## Rehearsal on 28 December

A private PostgreSQL 17 cluster on a Unix socket ran all 66 migrations from scratch and restored a dump of the preceding 65 before applying the new migration. The 69 existing public and private tables became 70 on both paths. Only the two GUEST entries changed in the metadata preflight. The nine unrelated absent objects on this baseline were unchanged. The claim checks verified direct access denial, valid and invalid keys, replay, rejection and cleanup. Twelve simultaneous different documents produced one winner. Twelve matching retries all succeeded. A forced rendering failure left the slot available and the next matching retry returned byte-identical PDF data. Independent text extraction verified PHP 251.00 in the generated file.

## Review access checkpoint

The web app and Android wrapper now use the same guest form and download. A local three-engine run passed 92 of 93 checks. Playwright WebKit rejected a mocked HTTP 307 before delivery. Reproduce with a real local redirect and retain the cross-origin guard. TypeScript, Java origin tests and Android script tests passed. Device evidence is still required.

The next additive migration, `20261228020000_guest_year.sql`, follows the receipt migration. It adds one non-renewing personal entitlement with a single redemption and a stable expiry on retries. The private function checks the current session and confirmed address. The authenticated API takes an empty JSON object at `POST /api/v1/account/guest-year`. Missing or invalid server configuration disables the offer. Exercise guest-year, guest-invoice, account-deletion and subscription-access SQL tests after applying both migrations in isolation. Reconcile the ordered manifest with the account-recovery PR before merging either branch.

The owner will set `VAYAD_GUEST_ADMIN_EMAIL` privately in Vercel. Leave it unset in source, public client variables, preview builds and logs. The optional email prompt and **Not now** action are outstanding at this checkpoint. Typing an address alone must never authenticate an existing customer or create administrative privileges. Keep email-only reviewer access isolated from customer accounts. No production migration, subscription change, signing or deployment has been made.

## Acceptance on devices

Use a clean profile. Confirm the phone is unlocked first, then make a Standard invoice with two fractional prices. Check the total, due date, currency precision and invoice number against the saved file. Cancel saving and retry. Test a second tab, an interrupted request, missing storage, closing, relaunch, Back, sign-in and sign-out. Check that a guest invoice never appears in the workspace and that the saved PDF is still accessible outside the app. Test VoiceOver, keyboard, large text, dark mode and Apple’s biometric and device-passcode prompts on real devices. Never enter a device passcode into Vayad.

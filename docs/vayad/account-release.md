# Account and invoice update

This review branch covers the sign-in gate, plan access, invoice setup, weather, navigation and the original fox and paper plane. Codex implemented the changes. Independent release review is pending.

## Access

An authenticated Free account gets a device draft, local contacts, standard invoice downloads and a single account slot. Paid accounts can use up to three device slots. Every identity signs in separately. A billing choice in the preview does not change access. Slots contain salted identity digests. Clearing browser or application storage resets them. This is a per-installation limit.

The server requires verified active membership and an unexpired entitlement for paid actions. Browser profiles and token metadata cannot grant a plan. Free users retain account security and privacy requests. Invoice totals and PDF creation still require a connection. Download a copy before signing out.

## Follow-up to PR #33

Codex added the saved-draft archive, refreshed action icons and a short-screen regression test. The web and Apple clients now send a verified session for invoice calculations. The quotation and totals endpoints reject unsigned requests. The old sample PDF and template fixtures run only in local test mode.

Standard (`VAY-001`) is the only Free download. The historical catalog still decodes the ten original snapshot IDs. Its proposal flags cannot grant access. When a Free account opens an older layout, the editor uses Standard for both review and download and keeps the original design reference on the device. Test recovery after an upgrade, both PDF request formats, attempts to specify a different layout in the request body and both page orientations.

At startup, the account gate waits for a valid plan report before assigning a device slot. An offline refresh keeps the current editor available. A rejected session locks the workspace. Account-specific capability requests can return HTTP 401 even though the public service status page is available.

For release testing, exercise Free and paid accounts separately. Verify a failed startup check, retry after connectivity returns, background refresh, plan expiry, revocation and logout during a file save. Review the current OpenAPI contract with clients before rolling out authenticated calculations. Earlier apps that send unsigned requests need an update.

## Release checks

- Verify the Apple Services ID, authorized site, exact Supabase callback, production return URL, current client secret and the native Apple capability. Exercise both email relay choices and cancellation on a signed device.
- Run the web and API suites with synthetic identities. Only the isolated Playwright server enables fixtures. Verify that logged-out navigation, reload and Back return to sign-in and that the previous user's data is unavailable.
- Test VoiceOver, Reduce Motion, the system document picker, cancellation, sign-out, backgrounding and permissions on physical devices. Weather is optional. The web client shares approximate coordinates with MET Norway only after opt-in.
- Confirm the plan and privacy copy with the product and legal reviewers. Billing and invoice issuance require separate releases. Automation previews do not send messages.

## Collection workflow

Codex connected the group diagram and custom rules to one chronological forecast. A schedule request without scenario facts keeps the dates-only response. With facts, each row identifies its rule step, matching condition, action, collection path, safety block and any day 7 or 30 checkpoint. The service evaluates elapsed days in the selected time zone, counts eligible sends and stops after an explicit stop. The preview makes no ledger entries, enrollment changes or deliveries. Its scenario assumes conditions stay the same throughout the schedule. A running job checks fresh facts on each claim.

The scheduler resolves local clock changes again after a quiet period or weekend adjustment. It rejects equal quiet-hour endpoints, invalid calendar dates and overlapping occurrences. A worker must own a valid lease. A missed first attempt uses the original scheduled minute and the approved grace period. Transport retries have a separate limit. Existing approvals keep their immutable rule and digest.

Group discovery, approval and the delivery queue remain isolated. Production messaging, owner SMS and live collection enrollment stay disabled. A successful test cannot authorize delivery. Verify that paid, disputed, replied and pending-proof scenarios suppress reminders. Test partial payment, a send limit, an early claim, lease recovery, concurrent discovery and a scope change before execution.

## Database rollout

The forward migration is `20261215033100_subscription_access.sql`. Its SHA-256 is `9c01fe9f428e9c71433a28370188e9e43b51a9699af9e313a4b63b9b64177e61`.

Apply `20261215131500_draft_archive.sql` second. Its SHA-256 is `87e4b84d206471265c0d85a04744a04d75b0dd5f86da08225bba52b81f0f6f6c`. Run `supabase/tests/draft-archive.sql` in both rehearsals. Refresh the PostgREST schema cache and exercise both folders before rollout. The archive stores only membership for saved draft revisions. Moving a revision leaves invoice values and recurring schedules intact. A newly saved revision appears under Active.

Apply `20261216092700_collection_plan_guard.sql` third. Its SHA-256 is `d22bdcba7bfe2baba16b32abd3d4f421d0ae620a78d8a7e9103b8280352b1c97`. Run `supabase/tests/collection-plan-guard.sql` in both disposable rehearsals. This migration adds no customer rows or subscription grants. A group run requires the plan of the manager who approved its specific revision. A direct run checks the rule approver. An expired plan excludes new candidates. Due jobs with a lapsed approval enter review, retaining the audit history. Renewal does not replay failed jobs. Check the approvers and upcoming jobs before rollout. The queue takes a shared lock on the relevant entitlement until the claim transaction finishes. Monitor contention during billing changes. Leave uncertain dispatches in reconciliation and never replay them to test a rollout.

Before applying, obtain approval, back up the database and rehearse a restore. Test both a clean installation and a restored prior schema with `supabase/tests/subscription-access.sql`. Compare owner counts, draft and payment counts, pending runs and existing privacy access before and after the change. Verify subscriptions against an authorized billing source before enabling access. The migration creates no paid grants. Existing users without an entitlement will lose access to paid cloud features.

The transaction uses a three-second lock timeout and a thirty-second statement timeout. Schedule a low-traffic window. An acquisition timeout aborts the transaction. Investigate and retry during the next approved window. Retain the previous identity function for compatibility. After commit, pause affected operations and use a reviewed forward correction if checks fail. Do not disable isolation or delete records to recover access.

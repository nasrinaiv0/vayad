# Proposed database updates

These files are written and tested, but not part of the live database. CI applies all of them, in this order, to a
database it throws away. Nothing here runs by itself. Each one needs the owner's yes.

Before the first one, the live database needs every file in [`supabase/migrations`](../migrations), in name order.
Then take a backup and follow [the runbook](../../docs/vayad/production-runbook.md#2-database-migration-supabase-).

| Order | File | What it gives people | Needs first | Then switch on |
| --- | --- | --- | --- | --- |
| 1 | [settings-session-assurance](settings-session-assurance.sql) | A signed-out or stolen sign-in can no longer read or change settings, drafts, clients or a privacy request. For privacy requests the migration `20261226041500` already does this | A working sign-in on the live site | Nothing. It works at once |
| 2 | [personal-records-privacy](personal-records-privacy.sql) | The full download for large accounts, and deleting a complete draft | 1, and the migration `20261225110000` | `VAYAD_DRAFT_PRIVACY_ENABLED=1` |
| 3 | [apple-deletion-grant](apple-deletion-grant.sql) | Vayad leaves a person's Apple Account when we delete theirs | 1 and `20261225110000` | The four `VAYAD_APPLE_*` keys, see [Delete an account](../../docs/vayad/production-runbook.md#delete-an-account) |
| 4 | [personal-summary](personal-summary.sql) | Totals on Home for complete drafts | 1 | `VAYAD_PERSONAL_SUMMARY_ENABLED=1` |

The rest belongs to features for shared businesses that aren't offered yet. Leave them out of the live database.

| Order | File | For | Needs first |
| --- | --- | --- | --- |
| 5 | [mail-oauth-state](mail-oauth-state.sql) | Connecting a business mailbox | 1 |
| 6 | [mail-credential-vault](mail-credential-vault.sql) | Keeping its access encrypted | 5, and encryption keys |
| 7 | [payment-portal](payment-portal.sql) | A payment page, with pretend money only | Invoice corrections and collection enrolment, already in the migrations |
| 8 | [group-collection-sandbox-settlement](group-collection-sandbox-settlement.sql) | Pretend payments in that page | 7 |
| 9 | [mail-connections](mail-connections.sql) | The list of business mailboxes | 5 and 6 |

A person's own Gmail, Outlook, Yahoo or iCloud needs none of these. That is in the migrations.

## Apply one

1. Read the file, and compare its SHA-256 with the one the owner approved.
2. Apply the whole file at once. Each one is a single transaction, so an error leaves the database as it was.
3. Check it, as below, with two test accounts, before you switch anything on.
4. Write the date and the SHA-256 in the handoff record.

## Check it

1. **settings-session-assurance.** Sign in with a Free test account on two browsers. End the other session in settings.
   The ended browser can't open or cancel a privacy request. The first one still can, and can save its business details.
   This must give 8:

   ```sql
   select count(*) from pg_policies where policyname = 'require_active_settings_session';
   ```

2. **personal-records-privacy.** Switch it on. Delete a complete draft, and download the records of an account with
   more than 250 drafts. The file has every part, and nothing of the other account.
3. **apple-deletion-grant.** With the keys set, ask to delete a test account that signs in with Apple, choose Confirm
   with Apple, then run the deletion. Vayad is gone from that Apple Account. Do it once on iPhone and once on the web.
4. **personal-summary.** Not ready yet. It counts an invoice on the day of its last save and also counts archived ones,
   while Home calls the amount "Invoiced". First let it add up `vayad_private.client_estimates` where `latest`, by
   `issue_date` and without `invoice_draft_archive`. Then: Home shows the totals of a test account, and none of the other one.

## Go back

Switch the feature off first. That is enough for 2, 3 and 4, and keeps what is stored. To remove an update as well, run
its part below, the highest number first.

<!-- undo 4 -->
```sql
drop function vayad_private.read_personal_summary(uuid, uuid, text, integer);
```

Finish or cancel open deletions first. This forgets the stored Apple access, so those people remove Vayad themselves.

<!-- undo 3 -->
```sql
begin;
drop trigger settle_apple_deletion_grant on public.privacy_requests;
drop function vayad_private.settle_apple_deletion_grant(), vayad_private.store_apple_deletion_grant(uuid, uuid, text, uuid, text, bytea),
  vayad_private.read_apple_deletion_grant(uuid), vayad_private.forget_apple_deletion_grant(uuid);
drop table vayad_private.apple_deletion_grants;
commit;
```

<!-- undo 2 -->
```sql
begin;
drop function vayad_private.export_personal_page(uuid, uuid, text, text, uuid);
drop index public.invoice_drafts_owner_id, public.workspace_clients_personal_export, public.recurring_draft_rules_owner_id,
  public.recurring_draft_runs_owner_id, public.privacy_requests_requester_id;
commit;
```

Only when people can't use their own account. A stolen sign-in works again until it runs out.

<!-- undo 1 -->
```sql
begin;
do $$ declare item text; begin
  for item in select tablename from pg_policies where schemaname = 'public' and policyname = 'require_active_settings_session' loop
    execute format('drop policy require_active_settings_session on public.%I', item);
  end loop;
end $$;
drop trigger stamp_business_profile on public.business_profiles;
drop function vayad_private.stamp_business_profile();
create or replace function public.privacy_intake_available() returns boolean
language sql stable security invoker set search_path = '' as $$ select vayad_private.privacy_intake_available() $$;
create or replace function public.recurring_drafts_worker_available() returns boolean
language sql stable security invoker set search_path = '' as $$ select vayad_private.recurring_drafts_worker_available() $$;
commit;
```

The stricter check when a business is created stays. It refuses nobody with a valid sign-in.

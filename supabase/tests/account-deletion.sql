-- Synthetic accounts only. One approved request removes one account and everything that is only theirs. A shared
-- business keeps its clients, invoices and history. Whatever can't be done safely stops it before anything changes.
begin;
create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.person(n int) returns uuid language sql as $$ select ('ea000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.request(n int) returns uuid language sql as $$ select ('eb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.business(n int) returns uuid language sql as $$ select ('ec000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.thing(n int) returns uuid language sql as $$ select ('ed000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
create function pg_temp.act_as(n int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', pg_temp.person(n)::text, true),
    set_config('request.jwt.claims', format('{"session_id":"%s","role":"authenticated","is_anonymous":false,"aal":"aal1"}', pg_temp.person(n)), true) $$;
-- Why a deletion refuses to run, or null when it ran.
create function pg_temp.stopped(n int, keep boolean default false) returns jsonb language plpgsql as $$
declare why text;
begin
  perform vayad_private.erase_account(pg_temp.request(n), keep);
  return null;
exception when object_not_in_prerequisite_state then
  get stacked diagnostics why = pg_exception_detail;
  return why::jsonb;
end $$;

-- 1 has everything a personal account can have, 2 has the same and stays. 3 made a business, approved its rules and
-- shares it with owner 4. 5 is the only owner of a business with a colleague. 6 is alone in one with an issued
-- invoice, 7 alone in one without. 8 runs Vayad.
insert into auth.users(id, email, created_at) select pg_temp.person(n), 'person-' || n || '@example.test', now() from generate_series(1, 8) n;
insert into auth.sessions(id, user_id, aal) select pg_temp.person(n), pg_temp.person(n), 'aal1' from generate_series(1, 8) n;
insert into auth.identities(provider_id, user_id, provider) values ('apple-1', pg_temp.person(1), 'apple');
insert into auth.mfa_factors(user_id, status) values (pg_temp.person(1), 'unverified');
insert into vayad_private.console_owners(user_id) values (pg_temp.person(8));
create table auth.audit_log_entries (id uuid, payload json);
insert into auth.audit_log_entries select pg_temp.thing(n), json_build_object('actor_id', pg_temp.person(n), 'actor_username', 'person-' || n || '@example.test') from generate_series(1, 2) n;
create table auth.flow_state (id uuid, user_id uuid, provider_access_token text);
insert into auth.flow_state select pg_temp.thing(n), pg_temp.person(n), 'secret' from generate_series(1, 2) n;

insert into vayad_private.subscription_entitlements(owner_id, plan, starts_at, valid_until)
  select pg_temp.person(n), 'annual', now() - interval '1 day', now() + interval '1 year' from generate_series(1, 4) n;
do $$
declare
  p uuid;
  estimate jsonb;
begin
  for n in 1..2 loop
    p := pg_temp.person(n);
    insert into public.business_profiles(owner_id, profile) values (p, '{"schemaVersion":1,"use":"business","name":"Studio"}');
    insert into public.workspace_clients(id, owner_id, name, email, phone, opted_out)
      values (pg_temp.thing(n), p, 'North Studio', 'pay@north.example.test', '+639170000000', true);
    estimate := jsonb_build_object('version', 1, 'totals', jsonb_build_object('total', '100.00'), 'content', jsonb_build_object('client_name', 'North Studio',
      'draft_number', 'EST-1', 'payment_terms_days', 30, 'customer', jsonb_build_object('email', 'pay@north.example.test'), 'invoice', jsonb_build_object(
        'currency', 'PHP', 'issue_date', '2026-12-01', 'due_date', '2026-12-31', 'items', '[{"quantity":"1","unit_price":"100.00"}]'::jsonb)));
    perform vayad_private.persist_complete_draft(p, p, 'aal1', pg_temp.thing(10 + n), estimate);
    perform vayad_private.persist_complete_draft(p, p, 'aal1', pg_temp.thing(20 + n), jsonb_set(estimate, '{content,draft_number}', '"EST-2"'));
    perform vayad_private.record_payment(p, p, 'aal1', pg_temp.thing(30 + n), pg_temp.thing(10 + n), 40.00, '2026-12-05');
    perform vayad_private.save_client_design(p, p, 'aal1', pg_temp.thing(n), '{"design":{"template":"plain"}}');
    insert into public.invoice_draft_archive(draft_id, owner_id) values (pg_temp.thing(20 + n), p);
    insert into public.recurring_draft_rules(owner_id, source_draft_id, cadence, timezone, start_date)
      values (p, pg_temp.thing(20 + n), 'weekly', 'UTC', (now() at time zone 'UTC')::date);
    insert into vayad_private.deleted_draft_revisions(owner_id, draft_id) values (p, pg_temp.thing(40 + n));
    insert into vayad_private.personal_mailboxes(id, owner_id, provider, address, credential, reads_version, reads_accepted_at)
      values (pg_temp.thing(50 + n), p, 'gmail', 'studio-' || n || '@example.test', decode(repeat('ab', 40), 'hex'), 'v1', now());
    insert into vayad_private.personal_mailbox_states(state_digest, owner_id, session_id, provider, expires_at)
      values (sha256(uuid_send(p)), p, p, 'gmail', now() + interval '9 minutes');
    insert into vayad_private.personal_mailbox_attempts(owner_id, tried_at) values (p, now());
    insert into vayad_private.personal_mailbox_sends(owner_id, send_digest) values (p, sha256(uuid_send(p)));
    insert into vayad_private.follow_ups(id, owner_id, send_digest, choice_digest, mailbox_address, client_address, business, label, amount, subject, message_id, due_date, time_zone, wording)
      values (pg_temp.thing(60 + n), p, sha256(uuid_send(pg_temp.thing(60 + n))), sha256(uuid_send(pg_temp.thing(70 + n))), 'studio-' || n || '@example.test',
        'pay@north.example.test', 'Studio', 'EST-1', 'PHP 100.00', 'Estimate', '<' || n || '@example.test>', '2027-01-10', 'UTC', '{"due":"Hello"}');
    insert into vayad_private.follow_up_steps(follow_up_id, send_on, kind) values (pg_temp.thing(60 + n), '2027-01-10', 'due');
    insert into vayad_private.follow_up_settings(owner_id, paused) values (p, true);
    insert into vayad_private.terms_acceptances(owner_id, version, platform) values (p, '2026-12-24.1', 'web');
    insert into vayad_private.design_generation_attempts(subject_digest, reserved_at) values (sha256(uuid_send(p)), now());
    insert into vayad_private.ai_reports(owner_id, feature, reason, answer) values (p, 'chat', 'wrong', 'An answer');
    insert into vayad_private.background_uses(attempt_id, subject_digest, used_at) values (gen_random_uuid(), sha256(uuid_send(p)), now());
    insert into vayad_private.console_history(actor_id, subject_id, action, detail) values (pg_temp.person(8), p, 'access_given', '2027-12-25');
    if to_regclass('vayad_private.message_plans') is not null then
      insert into vayad_private.message_plans(id, owner_id, draft_id, time_zone) values (pg_temp.thing(80 + n), p, pg_temp.thing(10 + n), 'UTC');
      insert into vayad_private.message_steps(plan_id, position, send_on, channel, words) values (pg_temp.thing(80 + n), 1, '2027-01-10', 'viber', 'Hello');
    end if;
    if to_regclass('vayad_private.message_accounts') is not null then
      insert into vayad_private.message_accounts(id, owner_id, channel, provider, name, address, credential, waiting)
        values (pg_temp.thing(82 + n), p, 'telegram', 'telegram', 'Studio reminders', '@studio_' || n || '_bot', decode(repeat('ab', 40), 'hex'), false);
      insert into vayad_private.message_agreements(id, owner_id, client_id, channel, sender, reaches, token_digest, state, time_zone, wording, agreed_at)
        values (pg_temp.thing(84 + n), p, pg_temp.thing(n), 'telegram', '@studio_' || n || '_bot', '77' || n, sha256(uuid_send(pg_temp.thing(84 + n))), 'agreed', 'UTC', 'v1', now());
      insert into vayad_private.message_approvals(plan_id, owner_id, client_id, positions, wording, digest)
        values (pg_temp.thing(80 + n), p, pg_temp.thing(n), '{1}', 'v1', sha256('approved'));
      insert into vayad_private.message_sends(owner_id, client_id, plan_id, position, channel) values (p, pg_temp.thing(n), pg_temp.thing(80 + n), 1, 'telegram');
      insert into vayad_private.message_events(account_id, digest) values (pg_temp.thing(82 + n), sha256('event'));
    end if;
  end loop;
end $$;

insert into public.workspaces(id, name, created_by) values
  (pg_temp.business(3), 'Shared', pg_temp.person(3)), (pg_temp.business(5), 'Only one owner', pg_temp.person(5)),
  (pg_temp.business(6), 'Alone, with an invoice', pg_temp.person(6)), (pg_temp.business(7), 'Alone', pg_temp.person(7));
insert into public.workspace_members(workspace_id, user_id, role) values
  (pg_temp.business(3), pg_temp.person(3), 'owner'), (pg_temp.business(3), pg_temp.person(4), 'owner'),
  (pg_temp.business(5), pg_temp.person(5), 'owner'), (pg_temp.business(5), pg_temp.person(4), 'member'),
  (pg_temp.business(6), pg_temp.person(6), 'owner'), (pg_temp.business(7), pg_temp.person(7), 'owner');
insert into public.workspace_clients(id, owner_id, workspace_id, name) values
  (pg_temp.thing(100), pg_temp.person(3), pg_temp.business(3), 'Shared, billed'), (pg_temp.thing(101), pg_temp.person(3), pg_temp.business(3), 'Shared'),
  (pg_temp.thing(102), pg_temp.person(3), null, 'Personal'), (pg_temp.thing(106), pg_temp.person(6), pg_temp.business(6), 'Billed'),
  (pg_temp.thing(107), pg_temp.person(7), pg_temp.business(7), 'Not billed');
insert into public.invoices(id, workspace_id, client_id, number, currency, total_minor, issue_date, due_date, snapshot, snapshot_sha256) values
  (pg_temp.thing(200), pg_temp.business(3), pg_temp.thing(100), 'INV-0001', 'PHP', 10000, '2026-12-01', '2026-12-31', '{}', repeat('a', 64)),
  (pg_temp.thing(206), pg_temp.business(6), pg_temp.thing(106), 'INV-0001', 'PHP', 10000, '2026-12-01', '2026-12-31', '{}', repeat('b', 64));
insert into public.automation_rule_versions(id, workspace_id, definition, digest, approved_by) values
  ('rv_eeeeeeeeeeeeeeeeeeeeeeee', pg_temp.business(3), '{}', repeat('c', 64), pg_temp.person(3)),
  ('rv_ffffffffffffffffffffffff', pg_temp.business(7), '{}', repeat('d', 64), pg_temp.person(7));
insert into public.audit_events(workspace_id, actor, action) values (pg_temp.business(3), pg_temp.person(3)::text, 'plan.approved');
insert into public.client_activity(workspace_id, client_id, kind, summary, source, certainty, actor)
  values (pg_temp.business(3), pg_temp.thing(100), 'note.added', 'Called', 'owner', 'owner_recorded', pg_temp.person(3)::text);
insert into public.email_connections(id, workspace_id, provider, sender) values
  (pg_temp.thing(306), pg_temp.business(6), 'fake', 'billing@example.test'), (pg_temp.thing(303), pg_temp.business(3), 'gmail', 'studio-1@example.test');

-- Both customers have subscriptions. Download only their own readable facts.
insert into vayad_private.store_accounts(owner_id, store, account_tag)
  select pg_temp.person(n), 'play', repeat(n::text,64) from generate_series(1,2) n;
insert into vayad_private.store_receipts(owner_id,store,fingerprint,sealed,plan,state,starts_at,valid_until,active,ack_pending,revision,next_check)
  select pg_temp.person(n),'play',decode(repeat(n::text,64),'hex'),decode(repeat('cd',50),'hex'),
    'annual',case n when 1 then 'ACTIVE' else 'CANCELED' end,now()-interval '1 day',
    now()+interval '1 year',true,false,n,now()+interval '1 hour' from generate_series(1,2) n;
-- Every table with a person's records is in their download, or it is here with the reason it is not.
do $$
declare
  gaps text;
  mine jsonb;
  part text;
  tables constant jsonb := jsonb_build_object(
    'invoice_drafts', 'drafts', 'invoice_draft_snapshots', 'drafts', 'invoice_draft_archive', 'archived_drafts', 'workspace_clients', 'clients client_details',
    'recurring_draft_rules', 'recurring_drafts', 'recurring_draft_runs', 'recurring_runs', 'privacy_requests', 'privacy_requests', 'business_profiles', 'business_profile',
    'vayad_private.recorded_payments', 'recorded_payments', 'vayad_private.client_designs', 'client_designs', 'vayad_private.personal_mailboxes', 'mailboxes',
    'vayad_private.follow_ups', 'follow_ups', 'vayad_private.follow_up_steps', 'follow_ups', 'vayad_private.follow_up_settings', 'follow_ups_paused',
    'vayad_private.message_plans', 'message_plans', 'vayad_private.message_steps', 'message_plans',
    'vayad_private.message_approvals', 'message_plans', 'vayad_private.message_accounts', 'message_accounts',
    'vayad_private.message_agreements', 'message_agreements', 'vayad_private.message_sends', 'message_sends',
    'vayad_private.ai_reports', 'ai_reports', 'vayad_private.terms_acceptances', 'terms_accepted', 'vayad_private.subscription_entitlements', 'plan',
    'vayad_private.store_receipts', 'store_purchases');
  reasons constant jsonb := jsonb_build_object(
    'vayad_private.store_accounts', 'Pseudonymous store bindings used to verify ownership. No secrets belong in the download',
    'vayad_private.store_events', 'One-way delivery identifiers to keep notifications from applying twice',
    'vayad_private.store_retired', 'Only keyed hashes blocking replaced Google Play purchase tokens from reuse',
    'vayad_private.client_estimates', 'Worked out from the drafts, which are included',
    'vayad_private.deleted_draft_revisions', 'Only the numbers of deleted drafts, so that an old device cannot bring them back',
    'vayad_private.personal_mailbox_states', 'A one-time code for a sign-in that is under way, gone after ten minutes',
    'vayad_private.personal_mailbox_attempts', 'Only the times of recent connection attempts, gone after a day',
    'vayad_private.message_events', 'Only scrambled codes of notices that were handled, gone after 30 days',
    'vayad_private.personal_mailbox_sends', 'A scrambled code that stops a repeat of one email, gone after a day',
    'vayad_private.privacy_cases', 'How a request is handled. The person sees its date and whether it is on hold',
    'vayad_private.apple_deletion_grants', 'Apple''s access, sealed, only while a deletion is open',
    'vayad_private.console_owners', 'Who runs Vayad',
    'vayad_private.console_history', 'The operator''s own log. A request to see it is answered by a person',
    'workspaces', 'Belongs to the business, whose owner answers for it', 'workspace_members', 'Belongs to the business',
    'automation_rule_versions', 'Belongs to the business', 'vayad_private.group_collection_approvals', 'Belongs to the business',
    'vayad_private.invoice_corrections', 'Belongs to the business', 'vayad_private.mail_oauth_pending', 'A business''s mailbox sign-in that is under way, gone after minutes',
    'vayad_private.group_collection_enrollments', 'Belongs to the business');
begin
  -- A table reached from an account through links, or with a column that names a person, except where only a business links it.
  with recursive personal(item) as (
    select 'auth.users'::regclass
    union
    select c.conrelid::regclass from pg_catalog.pg_constraint c join personal p on c.confrelid = p.item
      join pg_catalog.pg_class t on t.oid = c.conrelid join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      where c.contype = 'f' and n.nspname in ('public', 'vayad_private') and p.item not in ('public.workspaces'::regclass, 'public.workspace_members'::regclass)
        and not exists (select from pg_catalog.pg_attribute a where a.attrelid = c.conrelid and a.attname = 'workspace_id' and a.attnotnull)
  ), named(item) as (
    select a.attrelid::regclass from pg_catalog.pg_attribute a join pg_catalog.pg_class t on t.oid = a.attrelid and t.relkind = 'r'
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      where n.nspname in ('public', 'vayad_private') and not a.attisdropped and a.atttypid = 'uuid'::regtype
        and a.attname in ('owner_id', 'user_id', 'requester_id', 'actor_id', 'subject_id', 'approved_by', 'created_by')
  )
  select string_agg(x.item::text, ', ' order by x.item::text) into gaps
    from (select item from personal union select item from named) x
    where x.item <> 'auth.users'::regclass and not tables ? x.item::text and not reasons ? x.item::text;
  perform pg_temp.must(gaps is null, 'Neither in the download nor listed with a reason: ' || gaps);

  perform pg_temp.act_as(1);
  set local role authenticated;
  mine := public.export_personal_records();
  reset role;
  for part in select distinct regexp_split_to_table(value, ' ') from jsonb_each_text(tables) loop
    perform pg_temp.must(mine ? part, 'The download has no ' || part);
    if part in ('privacy_requests', 'recurring_runs') or (part = 'message_plans' and to_regclass('vayad_private.message_plans') is null) then continue; end if;
    perform pg_temp.must(mine->part not in ('[]'::jsonb, 'null'::jsonb, '{}'::jsonb), 'The download is empty for ' || part);
  end loop;
  perform pg_temp.must(mine#>>'{client_details,0,phone}' = '+639170000000' and mine#>>'{client_details,0,opted_out}' = 'true'
    and not mine#>'{client_details,0}' ? 'owner_id', 'A client''s card is incomplete');
  perform pg_temp.must(jsonb_array_length(mine->'store_purchases')=1 and
    mine#>'{store_purchases,0}' = jsonb_build_object('store','play','plan','annual','state','ACTIVE',
      'starts_at',now()-interval '1 day','valid_until',now()+interval '1 year')
    and strpos(mine::text,repeat('cd',25))=0 and strpos(mine::text,repeat('1',64))=0,
    'A store secret, unrelated order or missing subscription in personal records');
  perform pg_temp.must(mine#>>'{mailboxes,0,address}' = 'studio-1@example.test' and strpos(mine::text, repeat('ab', 20)) = 0, 'The download shows the stored access');
  perform pg_temp.must(mine#>>'{message_agreements,0,state}' = 'agreed' and mine#>>'{message_agreements,0,reaches}' = '771' and mine#>>'{message_plans,0,sent_by_vayad,wording}' = 'v1'
    and strpos(mine::text, 'digest') = 0 and strpos(mine::text, '@studio_2_bot') = 0, 'The download of automatic reminders is wrong');
  perform pg_temp.must(strpos(mine::text, 'studio-2@example.test') = 0 and strpos(mine::text, pg_temp.person(2)::text) = 0
    and strpos(mine::text, pg_temp.thing(12)::text) = 0, 'The download shows another person''s records');
end $$;

-- The download in pages, for large accounts, holds the same parts. It is a proposal, so not every database has it.
do $$
declare
  mine jsonb;
  pages jsonb;
  part text;
begin
  if to_regprocedure('vayad_private.export_personal_page(uuid,uuid,text,text,uuid)') is null then return; end if;
  perform pg_temp.act_as(1);
  set local role authenticated;
  mine := public.export_personal_records();
  reset role;
  foreach part in array array['recorded_payments', 'client_designs', 'client_details', 'archived_drafts', 'mailboxes', 'follow_ups',
    'message_plans', 'message_accounts', 'message_agreements', 'message_sends', 'ai_reports', 'terms_accepted'] loop
    select coalesce(jsonb_agg(payload->'record' order by record_id), '[]') into pages
      from vayad_private.export_personal_page(pg_temp.person(1), pg_temp.person(1), 'aal1', part, null) where payload->>'section' = part;
    perform pg_temp.must(pages = mine->part, 'The pages and the direct download differ in ' || part);
  end loop;
  select payload->'record' into pages from vayad_private.export_personal_page(pg_temp.person(1), pg_temp.person(1), 'aal1', 'account', null);
  perform pg_temp.must(pages <> '{}' and mine @> pages, 'The pages and the direct download differ in the plan');
  perform pg_temp.must(not exists (select from vayad_private.export_personal_page(pg_temp.person(1), pg_temp.person(1), 'aal1', 'account', pg_temp.person(1))),
    'The last page repeats');
  begin
    perform vayad_private.export_personal_page(pg_temp.person(1), pg_temp.person(1), 'aal1', 'credentials', null);
    raise exception 'An unknown part was accepted';
  exception when invalid_parameter_value then null; end;
end $$;

insert into public.privacy_requests(id, requester_id, kind) select pg_temp.request(n), pg_temp.person(n), 'account_deletion' from generate_series(1, 8) n where n <> 4;
insert into public.privacy_requests(id, requester_id, kind) values (pg_temp.request(11), pg_temp.person(1), 'access'), (pg_temp.request(12), pg_temp.person(2), 'access');

-- What stops a deletion, each before anything changes.
do $$ begin perform pg_temp.must(pg_temp.stopped(1) ? 'not_in_review', 'Deleted before the review'); end $$;
update public.privacy_requests set status = 'in_review' where kind = 'account_deletion' and id = any(select pg_temp.request(n) from generate_series(1, 8) n);
do $$ begin
  update vayad_private.privacy_cases set hold_reason = 'dispute', hold_until = current_date + 30, hold_set_at = now() where request_id = pg_temp.request(1);
  perform pg_temp.must(pg_temp.stopped(1) = '{"on_hold":"dispute"}', 'Deleted while on hold');
  update vayad_private.privacy_cases set hold_reason = null, hold_until = null, hold_set_at = null where request_id = pg_temp.request(1);
  create schema vayad_backup_example;
  perform pg_temp.must(pg_temp.stopped(1) = '{"backup_copy":1}', 'Deleted while an old copy of the tables exists');
  drop schema vayad_backup_example;
  perform pg_temp.must(pg_temp.stopped(5) = '{"business_needs_owner":1}', 'Left a business without an owner');
  perform pg_temp.must(pg_temp.stopped(6) = '{"business_has_invoices":1}', 'Left issued invoices behind without a decision');
  perform pg_temp.must(pg_temp.stopped(8) ? 'console_owner', 'Deleted the account that runs Vayad');
  perform pg_temp.must((select count(*) from auth.users where email like 'person-_@example.test') = 8
    and (select count(*) from public.privacy_requests where status = 'in_review' and id = any(select pg_temp.request(n) from generate_series(1, 8) n)) = 7, 'A stopped deletion changed something');
  begin
    perform vayad_private.erase_account(pg_temp.request(12), false);
    raise exception 'Deleted an account for a request that asks for a copy';
  exception when no_data_found then null; end;
end $$;
-- A new table that forgets what happens to its rows is named, instead of failing half-way.
create table vayad_private.forgetful (owner_id uuid references auth.users(id));
insert into vayad_private.forgetful values (pg_temp.person(1));
do $$ begin perform pg_temp.must(pg_temp.stopped(1)->>'no_delete_rule' = 'vayad_private.forgetful', 'A table without a delete rule was not named'); end $$;
drop table vayad_private.forgetful;

-- Only the reviewer role can look and act, and it still cannot read a table with personal records.
set local role vayad_privacy_reviewer;
do $$
declare
  report jsonb := vayad_private.deletion_report('eb000000-0000-4000-8000-000000000001');
  mailbox record;
begin
  if (report->'stops', report->>'email', report->>'apple', report->>'usage_records', report#>>'{removes,public.invoice_drafts}',
      report#>>'{removes,vayad_private.personal_mailboxes}', report#>>'{unlinks,public.privacy_requests.requester_id}')
    is distinct from ('{}'::jsonb, 'person-1@example.test', 'true', '2', '2', '1', '2') then
    raise exception 'Unexpected report: %', report;
  end if;
  select * into strict mailbox from vayad_private.deletion_mailboxes('eb000000-0000-4000-8000-000000000001');
  if (mailbox.held_elsewhere, mailbox.address) is distinct from (true, 'studio-1@example.test') then
    raise exception 'A business still uses this mailbox, and nothing said so';
  end if;
  if to_regprocedure('vayad_private.deletion_message_accounts(uuid)') is not null then
    if (select array_agg(row(a.provider, a.held_elsewhere)::text) from vayad_private.deletion_message_accounts('eb000000-0000-4000-8000-000000000001') a)
        is distinct from array['(telegram,f)'] or exists (select from vayad_private.deletion_message_accounts('eb000000-0000-4000-8000-000000000012')) then
      raise exception 'The connected bot is missing, or a copy request shows one';
    end if;
  end if;
  if vayad_private.deletion_report('eb000000-0000-4000-8000-000000000012') is not null then
    raise exception 'A copy request was reported as a deletion';
  end if;
  begin
    perform 1 from public.invoice_drafts limit 1;
    raise exception 'The reviewer can read drafts';
  exception when insufficient_privilege then null; end;
end $$;
select vayad_private.erase_account('eb000000-0000-4000-8000-000000000001', false);
select vayad_private.erase_account('eb000000-0000-4000-8000-000000000003', false);
select vayad_private.erase_account('eb000000-0000-4000-8000-000000000007', false);
select vayad_private.erase_account('eb000000-0000-4000-8000-000000000006', true);
reset role;

do $$
declare
  item regclass;
  gone int;
  hits bigint;
  again jsonb;
begin
  foreach gone in array array[1, 3, 6, 7] loop
    perform pg_temp.must(not exists (select from auth.users where id = pg_temp.person(gone)), 'The account still exists: ' || gone);
    for item in select t.oid from pg_catalog.pg_class t join pg_catalog.pg_namespace n on n.oid = t.relnamespace
        where t.relkind = 'r' and n.nspname in ('public', 'vayad_private', 'auth') loop
      execute format('select count(*) from %s x where strpos(x::text, $1) > 0', item) into hits using pg_temp.person(gone)::text;
      perform pg_temp.must(hits = 0, format('%s still names person %s', item, gone));
      if item <> 'vayad_private.privacy_cases'::regclass then
        execute format('select count(*) from %s x where strpos(x::text, $1) > 0', item) into hits using 'person-' || gone || '@example.test';
        perform pg_temp.must(hits = 0, format('%s still has the address of person %s', item, gone));
      end if;
    end loop;
    perform pg_temp.must((select count(*) from vayad_private.design_generation_attempts where subject_digest = sha256(uuid_send(pg_temp.person(gone)))) = 0
      and (select count(*) from vayad_private.background_uses where subject_digest = sha256(uuid_send(pg_temp.person(gone)))) = 0, 'Usage records stayed');
    perform pg_temp.must((select status = 'completed' and requester_id is null from public.privacy_requests where id = pg_temp.request(gone))
      and (select notify_address from vayad_private.privacy_cases where request_id = pg_temp.request(gone)) = 'person-' || gone || '@example.test', 'The request is not ready to confirm');
  end loop;
  perform pg_temp.must((select status from public.privacy_requests where id = pg_temp.request(11)) = 'cancelled', 'Their other request stayed open');
  perform pg_temp.must((select count(*) from vayad_private.console_history where action = 'account_deleted' and actor_id is null and subject_id is null) = 4, 'The log is incomplete or names someone');

  -- Everyone else keeps everything.
  perform pg_temp.must((select count(*) from public.invoice_drafts where owner_id = pg_temp.person(2)) = 2
    and exists (select from vayad_private.recorded_payments where owner_id = pg_temp.person(2)) and exists (select from vayad_private.follow_ups where owner_id = pg_temp.person(2))
    and exists (select from vayad_private.personal_mailboxes where owner_id = pg_temp.person(2)) and exists (select from vayad_private.background_uses where subject_digest = sha256(uuid_send(pg_temp.person(2))))
    and (select count(*) from auth.audit_log_entries) = 1 and (select count(*) from auth.flow_state) = 1
    and (select status from public.privacy_requests where id = pg_temp.request(12)) = 'received', 'Another person lost something');

  -- The shared business goes on without the member. Its clients, invoice and history stay.
  perform pg_temp.must((select created_by is null from public.workspaces where id = pg_temp.business(3))
    and (select count(*) from public.workspace_clients where workspace_id = pg_temp.business(3) and owner_id is null) = 2
    and not exists (select from public.workspace_clients where id = pg_temp.thing(102)) and exists (select from public.invoices where id = pg_temp.thing(200))
    and (select actor from public.audit_events where workspace_id = pg_temp.business(3) and action = 'plan.approved') = 'deleted-account'
    and (select actor from public.client_activity where client_id = pg_temp.thing(100)) = 'deleted-account', 'The shared business lost something');
  -- Every query that runs a rule asks for an approver who is still a member, so this one runs no more.
  perform pg_temp.must((select approved_by is null and status = 'active' from public.automation_rule_versions where id = 'rv_eeeeeeeeeeeeeeeeeeeeeeee'), 'The rule changed in another way');
  begin
    update public.automation_rule_versions set approved_by = pg_temp.person(4) where id = 'rv_eeeeeeeeeeeeeeeeeeeeeeee';
    raise exception 'Someone took over an approval';
  exception when insufficient_privilege then null; end;

  perform pg_temp.must(not exists (select from public.workspaces where id = pg_temp.business(7)), 'An empty business stayed');
  perform pg_temp.must((select automation_paused from public.workspaces where id = pg_temp.business(6)) and exists (select from public.invoices where id = pg_temp.thing(206))
    and (select status from public.email_connections where id = pg_temp.thing(306)) = 'revoked', 'A business kept for its invoices is not silent');

  -- A second run finds nothing to do and says so.
  again := vayad_private.erase_account(pg_temp.request(1), false);
  perform pg_temp.must(not (again->>'account')::boolean and again->>'status' = 'completed' and (select count(*) from vayad_private.console_history where action = 'account_deleted') = 4, 'A second run did something');
  -- Removed by hand in the sign-in service first: the run only finishes the request.
  delete from vayad_private.console_owners where user_id = pg_temp.person(8);
  delete from auth.users where id = pg_temp.person(8);
  perform vayad_private.erase_account(pg_temp.request(8), false);
  perform pg_temp.must((select status from public.privacy_requests where id = pg_temp.request(8)) = 'completed', 'A request without an account stayed open');
end $$;

-- The colleague still sees the shared clients, and nobody else does.
set local role authenticated;
select pg_temp.act_as(4);
do $$ begin perform pg_temp.must((select count(*) from public.workspace_clients) = 2, 'The colleague cannot see the shared clients'); end $$;
select pg_temp.act_as(2);
do $$ begin perform pg_temp.must((select count(*) from public.workspace_clients) = 1, 'An unrelated person sees the shared clients'); end $$;
reset role;
rollback;

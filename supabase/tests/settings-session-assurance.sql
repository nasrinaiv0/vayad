-- Run after the proposed Settings guards on the synthetic restored baseline.
begin;
update vayad_private.privacy_intake set enabled = true;
insert into vayad_private.recurring_draft_worker_state(last_run_at) values (statement_timestamp())
  on conflict (singleton) do update set last_run_at = excluded.last_run_at;
insert into public.workspace_clients(owner_id, name, email)
  values ('91000000-0000-4000-8000-000000000002', 'Synthetic contact', 'fixture@example.test');

set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$
declare workspace_id uuid;
begin
  if not public.privacy_intake_available() or not public.recurring_drafts_worker_available() then
    raise exception 'Active session cannot check Settings availability';
  end if;
  update public.business_profiles
    set profile = '{"use":"business","name":"Synthetic studio"}', updated_at = '2099-01-01';
  if not found or not exists (
    select from public.business_profiles where updated_at = statement_timestamp()
  ) then
    raise exception 'Active profile update failed or client controlled its timestamp';
  end if;
  if (select count(*) from public.recurring_draft_rules) <> 1
     or (select count(*) from public.recurring_draft_runs) <> 1
     or (select count(*) from public.invoice_drafts) <> 2
     or (select count(*) from public.workspace_clients) <> 1 then
    raise exception 'Active account lost its Settings records';
  end if;
  insert into public.privacy_requests(kind) values ('account_deletion');
  workspace_id := vayad_private.create_workspace('Synthetic workspace');
  update public.workspaces set payment_terms_days = 14 where id = workspace_id;
  if not found then raise exception 'Active owner cannot edit defaults'; end if;
end $$;

-- Bounds cover the entire download, including the profile next to many large
-- snapshots. Fixture payloads are stored directly to exercise the SQL limit.
savepoint export_budget;
reset role;
with fixture_drafts as (
  insert into public.invoice_drafts(owner_id, currency, items)
  select '91000000-0000-4000-8000-000000000002', 'PHP',
    '[{"quantity":"1","unit_price":"10.00"}]'::jsonb
  from generate_series(1, 20)
  returning id, owner_id
)
insert into public.invoice_draft_snapshots(draft_id, owner_id, snapshot)
select id, owner_id, jsonb_build_object('version', 1, 'totals', '{}'::jsonb, 'content',
  jsonb_build_object('invoice', '{"items":[]}'::jsonb, 'payment_terms_days', 0,
    'presentation', jsonb_build_object('logo_png', repeat('A', 395000))))
from fixture_drafts;
set local role authenticated;
do $$ begin
  if jsonb_array_length(public.export_personal_records()->'drafts') <> 22 then
    raise exception 'Direct export rejected the within-limit rehearsal fixture';
  end if;
  update public.business_profiles set profile = jsonb_build_object(
    'use', 'business', 'fixture', repeat('A', 550000));
  begin
    perform public.export_personal_records();
    raise exception 'Direct export ignored the business profile in its byte limit';
  exception when program_limit_exceeded then null; end;
end $$;
rollback to savepoint export_budget;
release savepoint export_budget;

-- The second account is valid and sees none of the first account's Settings records.
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000001"}',true);
do $$ begin
  if exists (select from public.business_profiles)
     or exists (select from public.privacy_requests)
     or exists (select from public.recurring_draft_rules where owner_id <> (select auth.uid()))
     or exists (select from public.recurring_draft_runs where owner_id <> (select auth.uid()))
     or exists (select from public.workspace_clients)
     or exists (select from public.workspaces)
     or exists (select from public.workspace_members) then
    raise exception 'Settings records crossed the account boundary';
  end if;
end $$;

-- A valid access-token subject does not outlive its database session.
reset role;
delete from auth.sessions where id = '92000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  if public.privacy_intake_available() or public.recurring_drafts_worker_available()
     or exists (select from public.business_profiles)
     or exists (select from public.privacy_requests)
     or exists (select from public.recurring_draft_rules)
     or exists (select from public.recurring_draft_runs)
     or exists (select from public.invoice_drafts)
     or exists (select from public.workspace_clients)
     or exists (select from public.workspaces)
     or exists (select from public.workspace_members) then
    raise exception 'Revoked session still sees Settings records or availability';
  end if;
  update public.privacy_requests set status = 'cancelled';
  if found then raise exception 'Revoked session cancelled a request'; end if;
  begin
    insert into public.privacy_requests(kind) values ('access');
    raise exception 'Revoked session opened a request';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.create_workspace('Synthetic rejected workspace');
    raise exception 'Revoked session created a workspace';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
insert into auth.mfa_factors(user_id,status)
  values ('91000000-0000-4000-8000-000000000001','verified');
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000001"}',true);
do $$ begin
  if public.privacy_intake_available() then raise exception 'Settings omitted required MFA'; end if;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal2","session_id":"92000000-0000-4000-8000-000000000003"}',true);
do $$ begin
  if not public.privacy_intake_available() then raise exception 'Verified MFA session lost Settings access'; end if;
  insert into public.privacy_requests(kind) values ('access');
end $$;
rollback;

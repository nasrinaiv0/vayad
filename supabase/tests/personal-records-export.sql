begin;
insert into auth.users(id) values
  ('81000000-0000-4000-8000-000000000001'), ('81000000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
  ('85000000-0000-4000-8000-000000000001','81000000-0000-4000-8000-000000000001','aal1'),
  ('85000000-0000-4000-8000-000000000002','81000000-0000-4000-8000-000000000001','aal2');
insert into public.workspaces(id, name, created_by) values
  ('84000000-0000-4000-8000-000000000001', 'Organization', '81000000-0000-4000-8000-000000000001');
insert into public.workspace_members(workspace_id, user_id, role) values
  ('84000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'owner');
insert into public.invoice_drafts(id, owner_id, currency, items) values
  ('82000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"2","unit_price":"19.75"}]'),
  ('82000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000002', 'USD', '[{"quantity":"1","unit_price":"6.50"}]');
insert into public.recurring_draft_runs(draft_id, owner_id, timezone, scheduled_at) values
  ('82000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', 'UTC', now()),
  ('82000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000002', 'UTC', now());
insert into public.workspace_clients(id, owner_id, workspace_id, name, email) values
  ('83000000-0000-4000-8000-000000000001', '81000000-0000-4000-8000-000000000001', null, 'Own client', 'own@example.test'),
  ('83000000-0000-4000-8000-000000000002', '81000000-0000-4000-8000-000000000002', null, 'Other client', 'other@example.test'),
  ('83000000-0000-4000-8000-000000000003', '81000000-0000-4000-8000-000000000001',
   '84000000-0000-4000-8000-000000000001', 'Organization client', 'business@example.test');
insert into public.privacy_requests(requester_id, kind) values
  ('81000000-0000-4000-8000-000000000002', 'access');

set local role authenticated;
select set_config('request.jwt.claim.sub', '81000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"aal":"aal1","session_id":"85000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false}', true);
do $$
declare snapshot jsonb := public.export_personal_records();
begin
  if jsonb_array_length(snapshot->'drafts') <> 1 or jsonb_array_length(snapshot->'clients') <> 1
    or snapshot #>> '{clients,0,name}' <> 'Own client' or snapshot #>> '{drafts,0,items,0,unit_price}' <> '19.75'
    or jsonb_array_length(snapshot->'privacy_requests') <> 0 or (snapshot->'drafts'->0) ? 'owner_id'
    or jsonb_array_length(snapshot->'recurring_runs') <> 1
    or snapshot #>> '{recurring_runs,0,draft_id}' <> '82000000-0000-4000-8000-000000000001'
    or (snapshot->'recurring_runs'->0) ? 'owner_id' then
    raise exception 'Personal export leaked, lost or modified records';
  end if;
end $$;
reset role;

insert into auth.mfa_factors(user_id, status) values ('81000000-0000-4000-8000-000000000001', 'verified');
set local role authenticated;
do $$ begin
  begin
    perform public.export_personal_records();
    raise exception 'Password-only account exported despite MFA';
  exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims', '{"aal":"aal2","session_id":"85000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false}', true);
select public.export_personal_records() ->> 'version' as export_version;
reset role;

insert into public.invoice_drafts(owner_id, currency, items)
  select '81000000-0000-4000-8000-000000000001', 'PHP', '[{"quantity":"1","unit_price":"1.00"}]' from generate_series(1, 250);
set local role authenticated;
do $$ begin
  begin
    perform public.export_personal_records();
    raise exception 'Oversized exports silently returned partial data';
  exception when program_limit_exceeded then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform public.export_personal_records();
    raise exception 'Anonymous caller exported account data';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

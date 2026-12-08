-- Run after all migrations, using only disposable data.
begin;
insert into auth.users(id) values
  ('00000000-0000-0000-0000-000000000001'), ('00000000-0000-0000-0000-000000000002'),
  ('00000000-0000-0000-0000-000000000003'), ('00000000-0000-0000-0000-000000000004');
insert into public.workspaces(id, name, created_by) values
  ('10000000-0000-0000-0000-000000000001', 'Example A', '00000000-0000-0000-0000-000000000001'),
  ('10000000-0000-0000-0000-000000000002', 'Example B', '00000000-0000-0000-0000-000000000002');
insert into public.workspace_members values
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000001', 'owner'),
  ('10000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000002', 'owner'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000002', 'admin'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000003', 'member'),
  ('10000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000004', 'viewer');

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000001', true);
do $$
declare own_id constant uuid := '10000000-0000-0000-0000-000000000001';
declare other_id constant uuid := '10000000-0000-0000-0000-000000000002';
begin
  if not exists (select from public.workspaces where id = own_id and home_currency = 'PHP'
      and payment_terms_days = 30 and timezone = 'Asia/Manila') then
    raise exception 'Workspace defaults differ from current draft defaults';
  end if;
  update public.workspaces set home_currency = 'USD', timezone = 'America/New_York'
    where id = own_id;
  if not found then raise exception 'Owner cannot update workspace defaults'; end if;
  update public.workspaces set home_currency = 'EUR' where id = other_id;
  if found or exists (select from public.workspaces where id = other_id) then
    raise exception 'Owner can read or edit another workspace';
  end if;
  begin
    update public.workspaces set home_currency = 'XYZ' where id = own_id;
    raise exception 'Invalid currency accepted';
  exception when check_violation then null; end;
  begin
    update public.workspaces set payment_terms_days = 0 where id = own_id;
    raise exception 'Invalid payment terms accepted';
  exception when check_violation then null; end;
  begin
    update public.workspaces set timezone = 'Invalid/Zone' where id = own_id;
    raise exception 'Invalid time zone accepted';
  exception when check_violation then null; end;
  begin
    update public.workspaces set created_by = auth.uid() where id = own_id;
    raise exception 'Settings permissions let the owner update protected metadata';
  exception when insufficient_privilege then null; end;
  update public.workspaces set timezone = 'America/New_York' where id = own_id;
  update public.workspaces set automation_paused = true where id = own_id;
  if not found then raise exception 'Automation pause permission regressed'; end if;
end $$;

select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
do $$ begin
  update public.workspaces set payment_terms_days = 14
    where id = '10000000-0000-0000-0000-000000000001';
  if not found then raise exception 'Admin cannot update workspace defaults'; end if;
end $$;

do $$
declare actor uuid;
begin
  foreach actor in array array['00000000-0000-0000-0000-000000000003'::uuid,
      '00000000-0000-0000-0000-000000000004'::uuid] loop
    perform set_config('request.jwt.claim.sub', actor::text, true);
    if not exists (select from public.workspaces
        where home_currency = 'USD' and payment_terms_days = 14) then
      raise exception 'Member or viewer cannot read shared settings';
    end if;
    update public.workspaces set payment_terms_days = 60;
    if found then raise exception 'Member or viewer can edit settings'; end if;
  end loop;
end $$;

reset role;
set local role anon;
do $$ begin
  begin
    perform home_currency from public.workspaces;
    raise exception 'Anonymous requests can read workspace settings';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
do $$ begin
  if (select count(*) from public.audit_events where action = 'workspace_defaults_changed') <> 2
      or not exists (select from public.audit_events
        where actor = '00000000-0000-0000-0000-000000000001'
          and workspace_id = '10000000-0000-0000-0000-000000000001'
          and detail = '{"changed_fields": ["home_currency", "timezone"]}'::jsonb)
      or not exists (select from public.audit_events
        where actor = '00000000-0000-0000-0000-000000000002'
          and workspace_id = '10000000-0000-0000-0000-000000000001'
          and detail = '{"changed_fields": ["payment_terms_days"]}'::jsonb) then
    raise exception 'Expected one audit event per effective settings update';
  end if;
end $$;
rollback;

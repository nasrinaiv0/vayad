-- Synthetic operator and customer. Nothing leaves the transaction.
begin;
insert into auth.users(id,email,created_at) values
('ca000000-0000-4000-8000-000000000001','owner@example.test',now()),
('ca000000-0000-4000-8000-000000000002','customer@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('cb000000-0000-4000-8000-000000000001','ca000000-0000-4000-8000-000000000001','aal2'),
('cb000000-0000-4000-8000-000000000002','ca000000-0000-4000-8000-000000000002','aal2');
insert into vayad_private.console_owners(user_id) values ('ca000000-0000-4000-8000-000000000001');
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
values ('ca000000-0000-4000-8000-000000000002','annual',now(),now()+interval '1 year');
set local role authenticated;
set local request.jwt.claim.sub='ca000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$ begin
  if has_function_privilege('anon','public.release_notice(text,text)','execute')
     or has_table_privilege('authenticated','vayad_private.release_notices','select,update') then raise exception 'Unexpected access'; end if;
  begin perform public.console_publish('ios','info','Test',null,0); raise exception 'Missing MFA'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ declare v jsonb; term text; begin
  perform public.console_publish('ios','update','Available now','0.1.0',0);
  begin perform public.console_publish('ios','info','Old',null,0); raise exception 'Stale publication'; exception when serialization_failure then null; end;
  begin perform public.console_publish('android','info','',null,0); raise exception 'Empty message'; exception when invalid_parameter_value then null; end;
  v := public.console_read('customer@');
  if v #>> '{accounts,rows,0,source}' is distinct from 'external' or v #>> '{accounts,rows,0,plan}' is distinct from 'annual'
    or v #>> '{history,0,action}' is distinct from 'notice_published' or jsonb_array_length(v->'releases') <> 5 then raise exception 'Wrong overview'; end if;
  foreach term in array array['month','year','end'] loop
    begin
      perform public.console_set_access('ca000000-0000-4000-8000-000000000002',term,(v #>> '{accounts,rows,0,until}')::timestamptz);
      raise exception 'Changed external subscription with %', term;
    exception when check_violation then null; end;
  end loop;
end $$;
set local request.jwt.claim.sub='ca000000-0000-4000-8000-000000000002';
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000002","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ begin
  begin perform public.console_publish('ios','off','',null,1); raise exception 'Customer edited notice'; exception when insufficient_privilege then null; end;
  if public.release_notice('ios','0.1.0')->>'message' is distinct from 'Available now'
     or public.release_notice('ios','0.2.0') is not null or public.release_notice('android','0.1.0') is not null then raise exception 'Wrong audience'; end if;
end $$;
set local request.jwt.claim.sub='ca000000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"cb000000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal2"}';
do $$ begin
  perform public.console_publish('ios','off','',null,1);
  if public.release_notice('ios','0.1.0') is not null then raise exception 'Still published'; end if;
end $$;
-- One ordinary sign-in stays open while a separate MFA owner grants and withdraws access.
reset role;
insert into auth.users(id,email,created_at) values
('ca000000-0000-4000-8000-000000000003','review@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('cb000000-0000-4000-8000-000000000003','ca000000-0000-4000-8000-000000000003','aal1');
set local role authenticated;
do $$
declare
  reviewer constant uuid := 'ca000000-0000-4000-8000-000000000003';
  owner_claims constant text := current_setting('request.jwt.claims');
  owner_id constant text := current_setting('request.jwt.claim.sub');
  stage text;
  expiry timestamptz;
begin
  foreach stage in array array['free','year','end'] loop
    if stage <> 'free' then
      perform set_config('request.jwt.claim.sub',owner_id,true), set_config('request.jwt.claims',owner_claims,true);
      expiry := public.console_set_access(reviewer,stage,expiry);
      if (stage = 'year' and expiry is distinct from statement_timestamp() + interval '1 year')
        or (stage = 'end' and expiry is not null) then raise exception 'Wrong expiry at %', stage; end if;
    end if;
    perform set_config('request.jwt.claim.sub',reviewer::text,true),
      set_config('request.jwt.claims','{"session_id":"cb000000-0000-4000-8000-000000000003","role":"authenticated","is_anonymous":false,"aal":"aal1"}',true);
    if public.verify_workspace_access('personal') is distinct from jsonb_build_array('owner',stage='year')
      or public.console_access() is distinct from 'none' then raise exception 'Wrong account access at %', stage; end if;
    begin perform public.console_read(); raise exception 'Customer read console'; exception when insufficient_privilege then null; end;
  end loop;
end $$;
rollback;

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
do $$ declare v jsonb; begin
  perform public.console_publish('ios','update','Available now','0.1.0',0);
  begin perform public.console_publish('ios','info','Old',null,0); raise exception 'Stale publication'; exception when serialization_failure then null; end;
  begin perform public.console_publish('android','info','',null,0); raise exception 'Empty message'; exception when invalid_parameter_value then null; end;
  v := public.console_read('customer@');
  if v #>> '{accounts,rows,0,source}' is distinct from 'external' or v #>> '{accounts,rows,0,plan}' is distinct from 'annual'
    or v #>> '{history,0,action}' is distinct from 'notice_published' or jsonb_array_length(v->'releases') <> 5 then raise exception 'Wrong overview'; end if;
  begin perform public.console_set_access('ca000000-0000-4000-8000-000000000002','end',(v #>> '{accounts,rows,0,until}')::timestamptz);
    raise exception 'Changed external subscription'; exception when check_violation then null; end;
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
rollback;

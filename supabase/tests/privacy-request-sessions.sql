-- Synthetic accounts only. The first two sessions belong to one person on Free, on two devices.
begin;
insert into auth.users(id,email,created_at) values
('de000000-0000-4000-8000-000000000001','free@example.test',now()),
('de000000-0000-4000-8000-000000000002','other@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('df000000-0000-4000-8000-000000000001','de000000-0000-4000-8000-000000000001','aal1'),
('df000000-0000-4000-8000-000000000002','de000000-0000-4000-8000-000000000001','aal1'),
('df000000-0000-4000-8000-000000000003','de000000-0000-4000-8000-000000000002','aal1');
update vayad_private.privacy_intake set enabled = true;

create function pg_temp.must(ok boolean, what text) returns void language plpgsql as $$
begin if ok is not true then raise exception '%', what; end if; end $$;
create function pg_temp.use(person int, session int) returns void language sql as $$
  select set_config('request.jwt.claim.sub', 'de000000-0000-4000-8000-00000000000' || person, true),
    set_config('request.jwt.claims', format('{"session_id":"df000000-0000-4000-8000-00000000000%s","role":"authenticated","is_anonymous":false,"aal":"aal1"}', session), true) $$;
create function pg_temp.can_ask() returns boolean language plpgsql as $$
begin
  insert into public.privacy_requests(kind) values ('access');
  return true;
exception when insufficient_privilege then return false; end $$;

-- A person without a plan can ask, see it on both devices and take it back.
do $$ begin
  if to_regclass('vayad_private.subscription_entitlements') is not null then
    perform pg_temp.must(not exists (select from vayad_private.subscription_entitlements where owner_id = 'de000000-0000-4000-8000-000000000001'), 'This account has a plan');
  end if;
end $$;
set local role authenticated;
select pg_temp.use(1, 1);
insert into public.privacy_requests(kind) values ('account_deletion');
select pg_temp.use(1, 2);
do $$ begin
  perform pg_temp.must((select count(*) from public.privacy_requests) = 1, 'The other device misses the request');
  update public.privacy_requests set status = 'cancelled';
  perform pg_temp.must(found, 'The other device can''t take it back');
  insert into public.privacy_requests(kind) values ('account_deletion');
end $$;

-- "Sign out everywhere" on the first device ends the second one, although its access token still runs.
reset role;
delete from auth.sessions where id = 'df000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.use(1, 2);
do $$ begin
  perform pg_temp.must(not exists (select from public.privacy_requests), 'An ended session still reads requests');
  update public.privacy_requests set status = 'cancelled';
  perform pg_temp.must(not found, 'An ended session cancelled the deletion');
  perform pg_temp.must(not pg_temp.can_ask(), 'An ended session opened a request');
end $$;
-- Someone else's session doesn't stand in for it, and neither does none at all.
select pg_temp.use(1, 3);
do $$ begin perform pg_temp.must(not pg_temp.can_ask(), 'Another account''s session was accepted'); end $$;
select set_config('request.jwt.claims', '{"role":"authenticated","is_anonymous":false,"aal":"aal1"}', true);
do $$ begin perform pg_temp.must(not pg_temp.can_ask(), 'A token without a session was accepted'); end $$;

-- The first device keeps working, and the other account sees nothing of it.
select pg_temp.use(1, 1);
do $$ begin
  perform pg_temp.must((select count(*) from public.privacy_requests where status = 'received') = 1, 'The deletion request is gone');
  perform pg_temp.must(pg_temp.can_ask(), 'The live session can''t ask any more');
end $$;
select pg_temp.use(2, 3);
do $$ begin perform pg_temp.must(not exists (select from public.privacy_requests), 'Another account''s request is visible'); end $$;

-- The people who handle requests are not signed in as a person and still see the queue.
reset role;
set local role vayad_privacy_reviewer;
do $$ begin perform pg_temp.must((select count(*) from public.privacy_requests) = 3, 'The reviewer lost the queue'); end $$;
rollback;

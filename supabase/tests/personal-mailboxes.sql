-- Synthetic accounts only. Mailbox credentials stay private to their owner and one email is claimed once.
begin;
insert into auth.users(id,email,created_at) values
('da000000-0000-4000-8000-000000000001','one@example.test',now()),
('da000000-0000-4000-8000-000000000002','two@example.test',now());
insert into auth.sessions(id,user_id,aal) values
('db000000-0000-4000-8000-000000000001','da000000-0000-4000-8000-000000000001','aal1'),
('db000000-0000-4000-8000-000000000002','da000000-0000-4000-8000-000000000002','aal1');
do $$
declare
  item regclass;
  person text;
  fn regprocedure;
begin
  foreach item in array array['vayad_private.personal_mailboxes','vayad_private.personal_mailbox_states',
      'vayad_private.personal_mailbox_attempts','vayad_private.personal_mailbox_sends']::regclass[] loop
    if not (select relrowsecurity from pg_class where oid = item) then raise exception 'No row security on %', item; end if;
    foreach person in array array['anon','authenticated','vayad_mailbox_api'] loop
      if has_table_privilege(person, item, 'select,insert,update,delete') then raise exception '% can reach %', person, item; end if;
    end loop;
  end loop;
  for fn in select p.oid::regprocedure from pg_proc p where p.pronamespace = 'vayad_private'::regnamespace and p.proname like '%mailbox%' loop
    if has_function_privilege('anon', fn, 'execute') or has_function_privilege('authenticated', fn, 'execute') then
      raise exception 'A browser role can run %', fn;
    end if;
  end loop;
end $$;

set local role vayad_mailbox_api;
do $$
declare
  one constant uuid := 'da000000-0000-4000-8000-000000000001';
  two constant uuid := 'da000000-0000-4000-8000-000000000002';
  s1 constant uuid := 'db000000-0000-4000-8000-000000000001';
  s2 constant uuid := 'db000000-0000-4000-8000-000000000002';
  first_box constant uuid := 'dc000000-0000-4000-8000-000000000001';
  second_box constant uuid := 'dc000000-0000-4000-8000-000000000002';
  sealed constant bytea := decode(repeat('ab', 64), 'hex');
  renewed constant bytea := decode(repeat('cd', 64), 'hex');
  digest constant bytea := decode(repeat('01', 32), 'hex');
  sent constant bytea := decode(repeat('02', 32), 'hex');
  boxes jsonb;
  attempt text;
begin
  -- The session, its owner and its MFA level are checked on every call.
  foreach attempt in array array[
    format('select vayad_private.list_mailboxes(%L,%L,%L)', one, s2, 'aal1'),
    format('select vayad_private.list_mailboxes(%L,%L,%L)', one, s1, 'aal2'),
    format('select vayad_private.save_mailbox(%L,%L,%L,%L,%L,%L,%L)', one, s2, 'aal1', first_box, 'yahoo', 'a@example.test', sealed),
    format('select vayad_private.read_mailbox(%L,%L,%L,%L)', one, s2, 'aal1', first_box),
    format('select vayad_private.claim_mailbox_send(%L,%L,%L,%L,%L,false)', one, s2, 'aal1', sent, sent)] loop
    begin
      execute attempt;
      raise exception 'Allowed: %', attempt using errcode = 'P0001';
    exception when insufficient_privilege then null;
    end;
  end loop;

  -- A sign-in with Google or Microsoft is finished once, by the session and provider that started it.
  perform vayad_private.begin_mailbox_oauth(one, s1, 'aal1', 'gmail', digest);
  if vayad_private.complete_mailbox_oauth(two, s2, 'aal1', 'gmail', digest)
    or vayad_private.complete_mailbox_oauth(one, s1, 'aal1', 'outlook', digest)
    or not vayad_private.complete_mailbox_oauth(one, s1, 'aal1', 'gmail', digest)
    or vayad_private.complete_mailbox_oauth(one, s1, 'aal1', 'gmail', digest) then
    raise exception 'A sign-in was finished by the wrong person or twice';
  end if;

  perform vayad_private.save_mailbox(one, s1, 'aal1', first_box, 'yahoo', 'Studio@Example.test', sealed);
  boxes := vayad_private.list_mailboxes(one, s1, 'aal1');
  if jsonb_array_length(boxes) <> 1 or boxes #>> '{0,address}' <> 'studio@example.test' or boxes #>> '{0,provider}' <> 'yahoo'
    or boxes #> '{0,ready}' <> 'true' or boxes::text ~ 'abab' or boxes #> '{0,credential}' is not null then
    raise exception 'Wrong or unsafe mailbox list: %', boxes;
  end if;
  if vayad_private.list_mailboxes(two, s2, 'aal1') <> '[]'
    or exists (select from vayad_private.read_mailbox(two, s2, 'aal1', first_box))
    or vayad_private.refresh_mailbox(two, s2, 'aal1', first_box, sealed, renewed)
    or vayad_private.remove_mailbox(two, s2, 'aal1', first_box) then
    raise exception 'Another account reached the mailbox';
  end if;
  if (select r.credential from vayad_private.read_mailbox(one, s1, 'aal1', first_box) r) <> sealed then raise exception 'Wrong credential'; end if;

  -- Two renewals at once keep the first; a stale copy never replaces a newer one.
  if not vayad_private.refresh_mailbox(one, s1, 'aal1', first_box, sealed, renewed)
    or vayad_private.refresh_mailbox(one, s1, 'aal1', first_box, sealed, sealed) then
    raise exception 'A stale renewal was stored';
  end if;
  perform vayad_private.flag_mailbox(one, s1, 'aal1', first_box);
  if vayad_private.list_mailboxes(one, s1, 'aal1') #> '{0,ready}' <> 'false' then raise exception 'A refused mailbox looks ready'; end if;

  -- Connecting the same address again replaces the old access.
  perform vayad_private.save_mailbox(one, s1, 'aal1', second_box, 'other', 'studio@example.test', sealed);
  boxes := vayad_private.list_mailboxes(one, s1, 'aal1');
  if jsonb_array_length(boxes) <> 1 or boxes #>> '{0,id}' <> second_box::text or boxes #> '{0,ready}' <> 'true' then
    raise exception 'Reconnecting kept the old access';
  end if;
  for n in 1..9 loop
    perform vayad_private.save_mailbox(one, s1, 'aal1', gen_random_uuid(), 'other', format('box%s@example.test', n), sealed);
  end loop;
  begin
    perform vayad_private.save_mailbox(one, s1, 'aal1', gen_random_uuid(), 'other', 'eleventh@example.test', sealed);
    raise exception 'An eleventh mailbox was stored' using errcode = 'P0001';
  exception when program_limit_exceeded then null;
  end;

  -- Ten sign-in attempts an hour, counted for each account.
  for n in 1..10 loop
    if not vayad_private.begin_mailbox_check(one, s1, 'aal1') then raise exception 'Attempt % was refused', n; end if;
  end loop;
  if vayad_private.begin_mailbox_check(one, s1, 'aal1') or not vayad_private.begin_mailbox_check(two, s2, 'aal1') then
    raise exception 'The sign-in limit is wrong';
  end if;

  -- One email is claimed once. An unknown result stays claimed; a refused one can be tried again.
  if vayad_private.claim_mailbox_send(one, s1, 'aal1', sent, sent, false) <> 'new'
    or vayad_private.claim_mailbox_send(one, s1, 'aal1', sent, sent, false) <> 'unknown'
    or vayad_private.claim_mailbox_send(two, s2, 'aal1', sent, sent, false) <> 'new' then
    raise exception 'A send was claimed twice';
  end if;
  perform vayad_private.finish_mailbox_send(one, s1, 'aal1', sent, false);
  if vayad_private.claim_mailbox_send(one, s1, 'aal1', sent, sent, false) <> 'new' then raise exception 'A refused send stayed claimed'; end if;
  perform vayad_private.finish_mailbox_send(one, s1, 'aal1', sent, true);
  if vayad_private.claim_mailbox_send(one, s1, 'aal1', sent, sent, false) <> 'accepted' then raise exception 'An accepted send was forgotten'; end if;
  perform vayad_private.finish_mailbox_send(one, s1, 'aal1', sent, false);
  if vayad_private.claim_mailbox_send(one, s1, 'aal1', sent, sent, false) <> 'accepted' then raise exception 'An accepted send was undone'; end if;

  if not vayad_private.remove_mailbox(one, s1, 'aal1', second_box) or vayad_private.remove_mailbox(one, s1, 'aal1', second_box)
    or exists (select from vayad_private.read_mailbox(one, s1, 'aal1', second_box)) then
    raise exception 'Disconnecting kept the mailbox';
  end if;
end $$;
reset role;

-- An expired sign-in cannot be finished, and day-old claims are cleared by the next send.
insert into vayad_private.personal_mailbox_states(state_digest, owner_id, session_id, provider, expires_at)
  values (decode(repeat('03', 32), 'hex'), 'da000000-0000-4000-8000-000000000001', 'db000000-0000-4000-8000-000000000001', 'gmail', now() - interval '1 second');
update vayad_private.personal_mailbox_sends set claimed_at = now() - interval '25 hours';
set local role vayad_mailbox_api;
do $$ begin
  if vayad_private.complete_mailbox_oauth('da000000-0000-4000-8000-000000000001', 'db000000-0000-4000-8000-000000000001', 'aal1', 'gmail', decode(repeat('03', 32), 'hex')) then
    raise exception 'An expired sign-in was finished';
  end if;
  perform vayad_private.claim_mailbox_send('da000000-0000-4000-8000-000000000001', 'db000000-0000-4000-8000-000000000001', 'aal1', decode(repeat('04', 32), 'hex'), decode(repeat('05', 32), 'hex'), false);
end $$;
reset role;
do $$ begin
  if (select count(*) from vayad_private.personal_mailbox_sends) <> 1 then raise exception 'Old send records were kept'; end if;
end $$;

delete from auth.users where id = 'da000000-0000-4000-8000-000000000001';
do $$ begin
  if exists (select from vayad_private.personal_mailboxes) or exists (select from vayad_private.personal_mailbox_sends)
    or exists (select from vayad_private.personal_mailbox_states)
    or exists (select from vayad_private.personal_mailbox_attempts where owner_id = 'da000000-0000-4000-8000-000000000001') then
    raise exception 'Deleting the account kept mailbox records';
  end if;
end $$;
rollback;

-- The limits on a day's emails: counted for each account and each way of sending, and never for a repeat.
\set ON_ERROR_STOP on
begin;
insert into auth.users(id, email) values ('da100000-0000-4000-8000-000000000001', 'one@example.test'), ('da100000-0000-4000-8000-000000000002', 'two@example.test');
insert into auth.sessions(id, user_id, aal) values ('db100000-0000-4000-8000-000000000001', 'da100000-0000-4000-8000-000000000001', 'aal1'),
  ('db100000-0000-4000-8000-000000000002', 'da100000-0000-4000-8000-000000000002', 'aal1');

create function pg_temp.claim(who integer, email integer, person integer, by_vayad boolean) returns text language sql as $$
  select vayad_private.claim_mailbox_send(('da100000-0000-4000-8000-00000000000' || who)::uuid, ('db100000-0000-4000-8000-00000000000' || who)::uuid,
    'aal1', sha256(convert_to('email ' || by_vayad || email, 'UTF8')), sha256(convert_to('person ' || person, 'UTF8')), by_vayad)
$$;

set local role vayad_mailbox_api;
do $$ begin
  -- From Vayad's address: twenty people, then only people who already got one, up to fifty emails.
  for n in 1..20 loop
    if pg_temp.claim(1, n, n, true) <> 'new' then raise exception 'Person % was refused', n; end if;
  end loop;
  if pg_temp.claim(1, 21, 21, true) <> 'people' then raise exception 'A twenty-first person was allowed'; end if;
  for n in 21..50 loop
    if pg_temp.claim(1, n, 1 + n % 20, true) <> 'new' then raise exception 'Email % was refused', n; end if;
  end loop;
  if pg_temp.claim(1, 51, 1, true) <> 'emails' then raise exception 'A fifty-first email was allowed'; end if;
  -- A repeat gets its first answer, even at the limit. Nothing about the refused ones was kept.
  if pg_temp.claim(1, 7, 7, true) <> 'unknown' then raise exception 'A repeat was counted'; end if;

  -- The person's own mailbox and other accounts have their own count.
  for n in 1..200 loop
    if pg_temp.claim(1, n, n, false) <> 'new' then raise exception 'Mailbox email % was refused', n; end if;
  end loop;
  if pg_temp.claim(1, 201, 1, false) <> 'emails' then raise exception 'The mailbox limit is wrong'; end if;
  if pg_temp.claim(2, 51, 1, true) <> 'new' then raise exception 'One account used up another account''s limit'; end if;

  -- An email that was certainly not sent gives its place back.
  perform vayad_private.finish_mailbox_send('da100000-0000-4000-8000-000000000001', 'db100000-0000-4000-8000-000000000001', 'aal1',
    sha256(convert_to('email true7', 'UTF8')), false);
  if pg_temp.claim(1, 51, 1, true) <> 'new' then raise exception 'A refused email kept its place'; end if;

  begin
    perform pg_temp.claim(1, 300, null, true);
    raise exception 'An email without a recipient was claimed' using errcode = 'P0001';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

-- The count covers the last 24 hours.
update vayad_private.personal_mailbox_sends set claimed_at = now() - interval '25 hours';
do $$ begin
  if pg_temp.claim(1, 400, 400, true) <> 'new' then raise exception 'Yesterday''s emails still count'; end if;
  if (select count(*) from vayad_private.personal_mailbox_sends) <> 1 then raise exception 'Old claims were kept'; end if;
  if has_function_privilege('authenticated', 'vayad_private.claim_mailbox_send(uuid,uuid,text,bytea,bytea,boolean)', 'execute')
    or has_function_privilege('anon', 'vayad_private.claim_mailbox_send(uuid,uuid,text,bytea,bytea,boolean)', 'execute')
    or to_regprocedure('vayad_private.claim_mailbox_send(uuid,uuid,text,bytea)') is not null then
    raise exception 'The claim can be reached another way';
  end if;
end $$;
rollback;

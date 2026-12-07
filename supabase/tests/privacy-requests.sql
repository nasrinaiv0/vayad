begin;
insert into auth.users(id) values
  ('40000000-0000-0000-0000-000000000001'), ('40000000-0000-0000-0000-000000000002');
set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000001', true);
do $$ begin
  if public.privacy_intake_available() then raise exception 'Intake enabled by default'; end if;
  begin
    insert into public.privacy_requests(kind) values ('account_deletion');
    raise exception 'Intake accepted a request while disabled';
  exception when insufficient_privilege then null; end;
end $$;

reset role;
update vayad_private.privacy_intake set enabled = true;
set local role authenticated;
do $$ begin
  if not public.privacy_intake_available() then raise exception 'Enabled intake not visible'; end if;
  insert into public.privacy_requests(kind) values ('account_deletion'), ('access');
  begin
    insert into public.privacy_requests(kind) values ('account_deletion');
    raise exception 'Duplicate active deletion request accepted';
  exception when unique_violation then null; end;
  begin
    insert into public.privacy_requests(kind, requester_id) values ('erasure', '40000000-0000-0000-0000-000000000002');
    raise exception 'Requester identity could be forged';
  exception when insufficient_privilege then null; end;
  begin
    update public.privacy_requests set status = 'completed' where kind = 'access';
    raise exception 'Requester marked their request complete';
  exception when insufficient_privilege or check_violation then null; end;
end $$;
select set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000002', true);
do $$ begin
  if exists (select from public.privacy_requests) then raise exception 'Found another account request'; end if;
  update public.privacy_requests set status = 'cancelled';
  if found then raise exception 'Cancelled another account request'; end if;
end $$;

reset role;
set local role vayad_privacy_reviewer;
update public.privacy_requests set status = 'in_review' where kind = 'access';
do $$ begin
  begin
    update public.privacy_requests set status = 'received' where kind = 'access';
    raise exception 'Reviewer could reverse an in-progress request';
  exception when check_violation then null; end;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '40000000-0000-0000-0000-000000000001', true);
do $$ begin
  update public.privacy_requests set status = 'cancelled' where kind = 'access';
  if found then raise exception 'Cancelled a request under review'; end if;
  update public.privacy_requests set status = 'cancelled' where kind = 'account_deletion';
  if not found then raise exception 'Requester cannot cancel a received request'; end if;
  insert into public.privacy_requests(kind) values ('account_deletion');
end $$;
reset role;
set local role anon;
do $$ begin
  begin
    perform 1 from public.privacy_requests;
    raise exception 'Anonymous read allowed';
  exception when insufficient_privilege then null; end;
end $$;
rollback;

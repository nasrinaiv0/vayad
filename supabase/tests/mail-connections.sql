-- Mailbox records: manager-only, one live row per mailbox, revoke discards stored tokens.
begin;
insert into public.workspaces(id,name,created_by)
values ('98400000-0000-4000-8000-000000000001','Synthetic mailboxes','91000000-0000-4000-8000-000000000001'),
       ('98400000-0000-4000-8000-000000000009','Other mailboxes','91000000-0000-4000-8000-000000000002');
insert into public.workspace_members values
 ('98400000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98400000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer'),
 ('98400000-0000-4000-8000-000000000009','91000000-0000-4000-8000-000000000002','owner');
do $$ begin
  if has_function_privilege('authenticated','vayad_private.prepare_mail_connection(uuid,uuid,uuid,text,text,text)','execute')
    or has_function_privilege('authenticated','vayad_private.list_mail_connections(uuid,uuid,uuid,text)','execute')
    or has_function_privilege('authenticated','vayad_private.revoke_mail_connection(uuid,uuid,uuid,text,uuid)','execute')
    or has_function_privilege('vayad_mail_delivery','vayad_private.prepare_mail_connection(uuid,uuid,uuid,text,text,text)','execute')
    or has_function_privilege('vayad_worker','vayad_private.list_mail_connections(uuid,uuid,uuid,text)','execute') then
    raise exception 'Mail connection privileges exceed the private contract';
  end if;
end $$;
set local role vayad_mail_oauth;
do $$
declare
  ws constant uuid := '98400000-0000-4000-8000-000000000001';
  other_ws constant uuid := '98400000-0000-4000-8000-000000000009';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  viewer constant uuid := '91000000-0000-4000-8000-000000000002';
  session constant uuid := '92000000-0000-4000-8000-000000000001';
  first_id uuid;
  again uuid;
  outlook_id uuid;
  listed jsonb;
begin
  first_id := vayad_private.prepare_mail_connection(ws,owner,session,'aal1','gmail','Owner@Example.test');
  again := vayad_private.prepare_mail_connection(ws,owner,session,'aal1','gmail','owner@example.test');
  if first_id is distinct from again then
    raise exception 'Reconnecting one mailbox created a second live connection';
  end if;
  outlook_id := vayad_private.prepare_mail_connection(ws,owner,session,'aal1','outlook','owner@example.test');
  listed := vayad_private.list_mail_connections(ws,owner,session,'aal1');
  if jsonb_array_length(listed) <> 2 or listed->0->>'sender' <> 'owner@example.test'
     or (listed->0->>'ready')::boolean then
    raise exception 'Mailbox list was wrong: %', listed;
  end if;

  begin
    perform vayad_private.list_mail_connections(ws,viewer,session,'aal1');
    raise exception 'A viewer listed workspace mailboxes';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.prepare_mail_connection(ws,viewer,session,'aal1','gmail','viewer@example.test');
    raise exception 'A viewer connected a mailbox';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.revoke_mail_connection(other_ws,owner,session,'aal1',first_id);
    raise exception 'A mailbox was revoked from another workspace';
  exception when insufficient_privilege or no_data_found then null;
  end;
  begin
    perform vayad_private.prepare_mail_connection(ws,owner,session,'aal1','fake','owner@example.test');
    raise exception 'An unsupported provider was accepted';
  exception when invalid_parameter_value then null;
  end;

  if vayad_private.revoke_mail_connection(ws,owner,session,'aal1',first_id)->>'status' <> 'revoked' then
    raise exception 'Revoke did not report the revoked state';
  end if;
  if jsonb_array_length(vayad_private.list_mail_connections(ws,owner,session,'aal1')) <> 1 then
    raise exception 'A revoked mailbox stayed listed';
  end if;
  again := vayad_private.prepare_mail_connection(ws,owner,session,'aal1','gmail','owner@example.test');
  if again = first_id then
    raise exception 'A revoked mailbox was silently reactivated';
  end if;
end $$;
reset role;
-- Revoking discards stored credentials.
insert into vayad_private.mail_credentials (workspace_id,connection_id,envelope,access_expires_at)
select c.workspace_id, c.id, decode(repeat('ab',40),'hex'), now() + interval '1 hour'
  from public.email_connections c
 where c.workspace_id = '98400000-0000-4000-8000-000000000001' and c.provider = 'outlook';
select vayad_private.revoke_mail_connection('98400000-0000-4000-8000-000000000001',
  '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001','aal1', c.id)
  from public.email_connections c
 where c.workspace_id = '98400000-0000-4000-8000-000000000001' and c.provider = 'outlook';
reset role;
do $$ begin
  if exists (select from vayad_private.mail_credentials where workspace_id = '98400000-0000-4000-8000-000000000001') then
    raise exception 'Revoked mailbox credentials were kept';
  end if;
end $$;
rollback;

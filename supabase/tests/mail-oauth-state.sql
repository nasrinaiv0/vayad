-- Exercise one-time state and expiry using fictional sessions, without provider traffic.
begin;
insert into public.workspaces(id,name,created_by)
values ('98300000-0000-4000-8000-000000000001','Synthetic mail','91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98300000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98300000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','admin');
insert into auth.sessions(id,user_id,aal) values
 ('98300000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000001','aal1');
do $$ begin
  if has_function_privilege('authenticated','vayad_private.begin_mail_oauth(uuid,uuid,uuid,text,text,bytea)','execute')
    or has_table_privilege('vayad_mail_oauth','vayad_private.mail_oauth_pending','select') then
    raise exception 'Mail authorization state privileges exceed the private contract';
  end if;
end $$;
set local role vayad_mail_oauth;
do $$
declare
  ws constant uuid := '98300000-0000-4000-8000-000000000001';
  owner constant uuid := '91000000-0000-4000-8000-000000000001';
  session constant uuid := '92000000-0000-4000-8000-000000000001';
  other_session constant uuid := '98300000-0000-4000-8000-000000000002';
  digest bytea := sha256(convert_to('private synthetic state','UTF8'));
begin
  if not vayad_private.begin_mail_oauth(ws,owner,session,'aal1','gmail',digest)
    or vayad_private.complete_mail_oauth(ws,owner,other_session,'aal1','gmail',digest)
    or vayad_private.complete_mail_oauth(ws,owner,session,'aal1','outlook',digest)
    or not vayad_private.complete_mail_oauth(ws,owner,session,'aal1','gmail',digest)
    or vayad_private.complete_mail_oauth(ws,owner,session,'aal1','gmail',digest) then
    raise exception 'Mail authorization state was transferable or reusable';
  end if;
  perform vayad_private.begin_mail_oauth(ws,owner,session,'aal1','gmail',digest);
end $$;
reset role;
update vayad_private.mail_oauth_pending set expires_at = statement_timestamp() - interval '1 second';
set local role vayad_mail_oauth;
do $$ begin
  if vayad_private.complete_mail_oauth('98300000-0000-4000-8000-000000000001',
    '91000000-0000-4000-8000-000000000001','92000000-0000-4000-8000-000000000001',
    'aal1','gmail',sha256(convert_to('private synthetic state','UTF8'))) then
    raise exception 'Expired mail authorization could be consumed';
  end if;
end $$;
rollback;

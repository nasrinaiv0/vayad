-- Disposable database with the synthetic 009 fixture and reviewed proposals.
begin;
insert into public.workspaces(id,name,created_by) values
 ('98900000-0000-4000-8000-000000000001','Fictional sender one','91000000-0000-4000-8000-000000000001'),
 ('98900000-0000-4000-8000-000000000002','Fictional sender two','91000000-0000-4000-8000-000000000002');
insert into public.workspace_members values
 ('98900000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98900000-0000-4000-8000-000000000002','91000000-0000-4000-8000-000000000002','owner');
insert into public.email_connections (id,workspace_id,provider,sender) values
 ('98900000-0000-4000-8000-000000000003','98900000-0000-4000-8000-000000000001','gmail','sender@example.test'),
 ('98900000-0000-4000-8000-000000000004','98900000-0000-4000-8000-000000000002','outlook','other@example.test');

do $$ begin
  if has_function_privilege('authenticated','vayad_private.read_mail_credential(uuid,uuid,text,text)','execute')
    or has_function_privilege('anon','vayad_private.read_mail_credential(uuid,uuid,text,text)','execute')
    or has_function_privilege('vayad_worker','vayad_private.read_mail_credential(uuid,uuid,text,text)','execute')
    or has_function_privilege('vayad_mail_oauth','vayad_private.read_mail_credential(uuid,uuid,text,text)','execute')
    or has_function_privilege('vayad_mail_delivery',
      'vayad_private.install_mail_credential(uuid,uuid,uuid,text,uuid,text,text,bytea,timestamptz)','execute')
    or has_table_privilege('vayad_mail_delivery','vayad_private.mail_credentials','select')
    or has_table_privilege('vayad_mail_oauth','vayad_private.mail_credentials','insert') then
    raise exception 'Unexpected mail credential privileges';
  end if;
end $$;

set local role vayad_mail_oauth;
do $$
declare
  ws constant uuid := '98900000-0000-4000-8000-000000000001';
  conn constant uuid := '98900000-0000-4000-8000-000000000003';
  session_id constant uuid := '92000000-0000-4000-8000-000000000001';
  actor constant uuid := '91000000-0000-4000-8000-000000000001';
  opaque constant bytea := decode(repeat('ab',64),'hex');
  expiry constant timestamptz := clock_timestamp()+interval '4 minutes';
begin
  begin
    perform vayad_private.install_mail_credential(ws,'91000000-0000-4000-8000-000000000002',
      '92000000-0000-4000-8000-000000000002','aal1',conn,'gmail','sender@example.test',opaque,expiry);
    raise exception 'Cross-account install was allowed';
  exception when insufficient_privilege then null; end;
  begin
    perform vayad_private.install_mail_credential(
      ws,actor,session_id,'aal1',conn,'gmail','different@example.test',opaque,expiry);
    raise exception 'Wrong sender was allowed';
  exception when insufficient_privilege then null; end;
  if not vayad_private.install_mail_credential(ws,actor,session_id,'aal1',conn,'gmail','sender@example.test',opaque,expiry)
    or vayad_private.install_mail_credential(ws,actor,session_id,'aal1',conn,'gmail','sender@example.test',
       decode(repeat('cd',64),'hex'),expiry) then
    raise exception 'A credential could not be installed once or was overwritten';
  end if;
end $$;

set local role vayad_mail_delivery;
do $$
declare
  ws constant uuid := '98900000-0000-4000-8000-000000000001';
  conn constant uuid := '98900000-0000-4000-8000-000000000003';
  claim_id constant uuid := '98900000-0000-4000-8000-000000000005';
  competing constant uuid := '98900000-0000-4000-8000-000000000006';
  opaque constant bytea := decode(repeat('ab',64),'hex');
  rotated constant bytea := decode(repeat('cd',64),'hex');
  expiry constant timestamptz := clock_timestamp()+interval '1 hour';
begin
  if vayad_private.read_mail_credential(ws,conn,'gmail','sender@example.test') is distinct from opaque
    or vayad_private.read_mail_credential(ws,conn,'outlook','sender@example.test') is not null
    or vayad_private.read_mail_credential(ws,conn,'gmail','other@example.test') is not null
    or vayad_private.read_mail_credential('98900000-0000-4000-8000-000000000002',
       conn,'gmail','sender@example.test') is not null then
    raise exception 'Read did not honor connection metadata';
  end if;
  if vayad_private.claim_mail_refresh(ws,conn,'gmail','sender@example.test',claim_id) is distinct from opaque
    or vayad_private.claim_mail_refresh(ws,conn,'gmail','sender@example.test',competing) is not null
    or vayad_private.finish_mail_refresh(ws,conn,'gmail','sender@example.test',competing,rotated,expiry)
    or not vayad_private.finish_mail_refresh(ws,conn,'gmail','sender@example.test',claim_id,rotated,expiry)
    or vayad_private.finish_mail_refresh(ws,conn,'gmail','sender@example.test',claim_id,opaque,expiry)
    or vayad_private.claim_mail_refresh(ws,conn,'gmail','sender@example.test',competing) is not null
    or vayad_private.read_mail_credential(ws,conn,'gmail','sender@example.test') is distinct from rotated then
    raise exception 'Refresh was not exclusive or did not store the rotated credential';
  end if;
end $$;

reset role;
insert into auth.mfa_factors(user_id,status)
values ('91000000-0000-4000-8000-000000000001','verified');
delete from auth.sessions where id = '92000000-0000-4000-8000-000000000002';
set local role authenticated;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000002',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000002"}',true);
do $$ begin
  update public.email_connections set status='revoked' where id='98900000-0000-4000-8000-000000000004';
  if found then raise exception 'Revoked session changed connection status'; end if;
end $$;
select set_config('request.jwt.claim.sub','91000000-0000-4000-8000-000000000001',true);
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal1","session_id":"92000000-0000-4000-8000-000000000001"}',true);
do $$ begin
  update public.email_connections set status='revoked' where id='98900000-0000-4000-8000-000000000003';
  if found then raise exception 'AAL1 session revoked a connection with MFA required'; end if;
end $$;
select set_config('request.jwt.claims','{"role":"authenticated","is_anonymous":false,"aal":"aal2","session_id":"92000000-0000-4000-8000-000000000003"}',true);
update public.email_connections set status='revoked' where id='98900000-0000-4000-8000-000000000003';
reset role;
do $$ begin
  if exists (select from vayad_private.mail_credentials where connection_id='98900000-0000-4000-8000-000000000003')
    or (select status from public.email_connections where id='98900000-0000-4000-8000-000000000003')
       is distinct from 'revoked' then
    raise exception 'Local revocation did not destroy the active envelope';
  end if;
end $$;
rollback;

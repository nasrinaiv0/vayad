-- Synthetic rows only. Run in the disposable clean and upgraded databases.
begin;
insert into auth.users(id) values ('72100000-0000-4000-8000-000000000001');
insert into auth.sessions(id,user_id,aal)
  values ('72200000-0000-4000-8000-000000000001','72100000-0000-4000-8000-000000000001','aal1');
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
  values ('72100000-0000-4000-8000-000000000001','monthly',now()-interval '1 day',now()+interval '1 day');
insert into public.workspaces(id,name,created_by)
  values ('72300000-0000-4000-8000-000000000001','Invoice checks','72100000-0000-4000-8000-000000000001');
insert into public.workspace_members values
  ('72300000-0000-4000-8000-000000000001','72100000-0000-4000-8000-000000000001','owner');
insert into public.workspace_clients(id,workspace_id,owner_id,name,email)
  values ('72400000-0000-4000-8000-000000000001','72300000-0000-4000-8000-000000000001',
          '72100000-0000-4000-8000-000000000001','Fixture','client@example.test');
insert into public.invoices(id,workspace_id,client_id,number,currency,total_minor,issue_date,due_date,snapshot,snapshot_sha256)
  select ('72500000-0000-4000-8000-00000000000'||n)::uuid, '72300000-0000-4000-8000-000000000001',
    '72400000-0000-4000-8000-000000000001','MATCH-'||n,'PHP',1000,'2027-01-01','2027-01-20','{}',repeat('c',64)
    from generate_series(1,5) n;
insert into public.payments(provider_payment_id,workspace_id,invoice_id,status,amount_minor)
  select number,workspace_id,id,case number when 'MATCH-5' then 'pending' else 'paid' end,
    case number when 'MATCH-2' then 400 else 1000 end
  from public.invoices where number in ('MATCH-2','MATCH-4','MATCH-5');
insert into public.payment_allocations(workspace_id,invoice_id,payment_id,kind,amount_minor)
  select workspace_id,invoice_id,provider_payment_id,'payment',amount_minor
    from public.payments where provider_payment_id in ('MATCH-2','MATCH-4');
insert into public.client_activity(workspace_id,client_id,invoice_id,kind,summary,source,certainty)
  select workspace_id,client_id,id,'reply.observed','Received a reply','owner','owner_recorded'
    from public.invoices where number='MATCH-3';
insert into vayad_private.invoice_corrections(workspace_id,invoice_id,id,kind,reason,currency,
  reduction_minor,outstanding_after_minor,actor_id)
  select workspace_id,id,gen_random_uuid(),'credit','pricing',currency,200,800,'72100000-0000-4000-8000-000000000001'
    from public.invoices where number='MATCH-1';
set local role authenticated;
set local request.jwt.claim.sub='72100000-0000-4000-8000-000000000001';
set local request.jwt.claims='{"session_id":"72200000-0000-4000-8000-000000000001","role":"authenticated","is_anonymous":false,"aal":"aal1"}';
do $$
declare
  ws uuid := '72300000-0000-4000-8000-000000000001';
  first_row record;
  second_row record;
begin
  if (select count(*) from public.preview_collection_scope(ws,'2027-01-17',true,'{}',true,'{}','{}')) <> 2 then
    raise exception 'Corrected, pending or settled invoices made it into the schedule';
  end if;
  select * into strict first_row from public.preview_collection_matches(ws,'2027-01-17',true,'{}',true,'{}','{}',null,1);
  select * into strict second_row from public.preview_collection_matches(ws,'2027-01-17',true,'{}',true,'{}','{}',first_row.invoice_id);
  if (first_row.invoice_number,first_row.outstanding_minor,first_row.issue_date,first_row.partly_paid,first_row.reply_observed)
       is distinct from ('MATCH-2'::text,600::bigint,date '2027-01-01',true,false)
    or (second_row.invoice_number,second_row.partly_paid,second_row.reply_observed)
       is distinct from ('MATCH-3'::text,false,true) then
    raise exception 'Match evidence crossed invoice boundaries';
  end if;
  if exists (select from public.preview_collection_matches(ws,'2027-01-18',true,'{}',true,'{}','{}'))
    or exists (select from public.automation_jobs where workspace_id=ws) then
    raise exception 'Wrong due cohort or a preview wrote jobs';
  end if;
  begin
    perform public.preview_collection_matches(gen_random_uuid(),'2027-01-17',true,'{}',true,'{}','{}');
    raise exception 'A foreign workspace returned match information';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
update vayad_private.subscription_entitlements set revoked_at=now()
  where owner_id='72100000-0000-4000-8000-000000000001';
set local role authenticated;
do $$ begin
  perform public.preview_collection_matches('72300000-0000-4000-8000-000000000001','2027-01-17',true,'{}',true,'{}','{}');
  raise exception 'Schedule details remained accessible after revocation';
exception when insufficient_privilege then null; end $$;
rollback;

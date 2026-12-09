-- Synthetic 009 restore, then reviewed draft/privacy proposals and summary proposal.
begin;
insert into auth.users(id) values
 ('98100000-0000-4000-8000-000000000001'), ('98100000-0000-4000-8000-000000000002');
insert into auth.sessions(id,user_id,aal) values
 ('98200000-0000-4000-8000-000000000001','98100000-0000-4000-8000-000000000001','aal1'),
 ('98200000-0000-4000-8000-000000000002','98100000-0000-4000-8000-000000000002','aal1');
insert into public.workspace_clients(owner_id,name) values
  ('98100000-0000-4000-8000-000000000001','Synthetic summary contact'),
  ('98100000-0000-4000-8000-000000000002','Other synthetic contact');
insert into public.invoice_drafts(id, owner_id, currency, items, created_at) values
  ('99000000-0000-4000-8000-000000000001','98100000-0000-4000-8000-000000000001',
    'USD','[{"quantity":"1","unit_price":"99.00"}]',statement_timestamp()),
  ('99000000-0000-4000-8000-000000000002','98100000-0000-4000-8000-000000000001',
    'EUR','[{"quantity":"1","unit_price":"1.00"}]',statement_timestamp() - interval '8 days'),
  ('99000000-0000-4000-8000-000000000005','98100000-0000-4000-8000-000000000002',
    'PHP','[{"quantity":"1","unit_price":"1.00"}]',statement_timestamp());

set local role authenticated;
do $$ begin
  if has_function_privilege('authenticated',
     'vayad_private.read_personal_summary(uuid, uuid, text, integer)', 'execute')
     or has_function_privilege('anon',
     'vayad_private.read_personal_summary(uuid, uuid, text, integer)', 'execute') then
    raise exception 'Browser roles can execute the summary function';
  end if;
end $$;
reset role;

set local role vayad_draft_api;
do $$
declare
  owner_a constant uuid := '98100000-0000-4000-8000-000000000001';
  owner_b constant uuid := '98100000-0000-4000-8000-000000000002';
  session_a constant uuid := '98200000-0000-4000-8000-000000000001';
  session_b constant uuid := '98200000-0000-4000-8000-000000000002';
  root_id constant uuid := '99000000-0000-4000-8000-000000000003';
  leaf_id constant uuid := '99000000-0000-4000-8000-000000000004';
  root jsonb := '{"version":1,"content":{"payment_terms_days":0,"invoice":{"currency":"KWD",
    "items":[{"quantity":"1","unit_price":"1.234"}]}},"totals":{"total":"1.234"}}';
  summary jsonb;
begin
  perform vayad_private.persist_complete_draft(owner_a, session_a, 'aal1', root_id, root);
  perform vayad_private.persist_complete_draft(owner_a, session_a, 'aal1', leaf_id,
    jsonb_set(jsonb_set(jsonb_set(root, '{content,previous_draft_id}', to_jsonb(root_id)),
      '{content,invoice,items,0,quantity}', '"2"'), '{totals,total}', '"2.468"'));
  summary := vayad_private.read_personal_summary(owner_a, session_a, 'aal1', 7);
  if summary #>> '{personal_client_count}' is distinct from '1' or
      (summary->'currencies'->0) is distinct from
       '{"currency":"KWD","complete_count":1,"legacy_count":0,"provisional_total":"2.468"}'::jsonb or
      (summary->'currencies'->1) is distinct from
       '{"currency":"USD","complete_count":0,"legacy_count":1,"provisional_total":null}'::jsonb or
      jsonb_array_length(summary->'currencies') <> 2 then
    raise exception 'Revision, provisional totals, currencies or window are wrong';
  end if;
  summary := vayad_private.read_personal_summary(owner_b, session_b, 'aal1', 7);
  if jsonb_array_length(summary->'currencies') <> 1
      or (summary #>> '{currencies,0,currency}') is distinct from 'PHP' then
    raise exception 'Summary returned other account data';
  end if;
  begin
    perform vayad_private.read_personal_summary(owner_b, session_a, 'aal1', 7);
    raise exception 'Foreign session received a summary';
  exception when insufficient_privilege then null;
  end;
  begin
    perform vayad_private.read_personal_summary(owner_a, session_a, 'aal1', 1);
    raise exception 'Unapproved summary window';
  exception when invalid_parameter_value then null;
  end;
end $$;
reset role;

insert into public.invoice_drafts(owner_id, currency, items)
select '98100000-0000-4000-8000-000000000002', 'PHP', '[{"quantity":"1","unit_price":"1.00"}]'
from generate_series(1, 2000);
set local role vayad_draft_api;
do $$ begin
  begin
    perform vayad_private.read_personal_summary('98100000-0000-4000-8000-000000000002',
      '98200000-0000-4000-8000-000000000002', 'aal1', 7);
    raise exception 'Oversized summary returned partial data';
  exception when program_limit_exceeded then null;
  end;
end $$;
reset role;
delete from auth.sessions where id = '98200000-0000-4000-8000-000000000001';
set local role vayad_draft_api;
do $$ begin
  begin
    perform vayad_private.read_personal_summary('98100000-0000-4000-8000-000000000001',
      '98200000-0000-4000-8000-000000000001', 'aal1', 7);
    raise exception 'Revoked session received a summary';
  exception when insufficient_privilege then null;
  end;
end $$;
rollback;

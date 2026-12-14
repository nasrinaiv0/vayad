-- Assertions for disposable databases only; no fixture or production mutations.
do $$
begin
  if to_regclass('public.invoice_draft_snapshots') is null
     or to_regclass('vayad_private.invoice_corrections') is null
     or to_regclass('vayad_private.group_collection_discovery_exceptions') is null
     or to_regprocedure('vayad_private.require_collection_manager(uuid,uuid,uuid,text)') is null
     or to_regprocedure('vayad_private.approve_collection_rule(uuid,uuid,uuid,text,jsonb,text)') is null
     or to_regprocedure('vayad_private.invoice_receivable(uuid,uuid)') is null
     or to_regprocedure('vayad_private.claim_collection_job_before_group(uuid)') is null then
    raise exception 'CX13 tracked prerequisite missing';
  end if;
  if has_function_privilege('anon','vayad_private.approve_collection_rule(uuid,uuid,uuid,text,jsonb,text)','execute')
     or has_function_privilege('authenticated','vayad_private.claim_group_collection_candidate()','execute')
     or has_table_privilege('authenticated','vayad_private.invoice_corrections','insert')
     or has_table_privilege('anon','public.invoice_draft_snapshots','select')
     or has_table_privilege('vayad_collection_runner','vayad_private.group_collection_versions','select') then
    raise exception 'CX13 exceeded role boundary';
  end if;
  if exists (select from vayad_private.workspace_issuance_releases where collection_enabled or corrections_enabled) then
    raise exception 'CX13 activated production-like capability';
  end if;
  if exists (select from pg_class c join pg_namespace n on n.oid=c.relnamespace
    where (n.nspname,c.relname) in (('public','invoice_draft_snapshots'),('vayad_private','invoice_corrections'),('vayad_private','group_collection_discovery_exceptions')) and not c.relrowsecurity) then
    raise exception 'CX13 table missing RLS';
  end if;
end $$;

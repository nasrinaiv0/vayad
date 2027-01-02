-- Read-only structural checks for the subscription-aware draft client.
-- Each value must be true. Also compare migration fingerprints and perform
-- authenticated canaries. A compatible shape cannot prove business behavior.
with required(signature) as (values
  ('public.verify_workspace_identity(text)'),
  ('public.verify_workspace_access(text)'),
  ('public.export_personal_records()')
), access as (
  select signature,to_regprocedure(signature) as oid from required
), protected(name) as (values
  ('public.invoice_drafts'), ('public.invoice_draft_snapshots'),
  ('public.invoice_draft_archive'), ('public.workspace_clients'),
  ('vayad_private.subscription_entitlements'), ('vayad_private.store_accounts'),
  ('vayad_private.store_receipts'), ('vayad_private.store_events'), ('vayad_private.store_retired')
)
select
  (select bool_and(coalesce(has_function_privilege('authenticated',oid,'execute')
    and not has_function_privilege('anon',oid,'execute'),false)) from access)
    and coalesce(has_schema_privilege('authenticated',to_regnamespace('vayad_private'),'usage'),false)
    and exists (select from pg_proc p
      where p.oid=to_regprocedure('public.export_personal_records()') and not p.prosecdef
        and p.prolang=(select oid from pg_language where lanname='sql')
        and p.provolatile='s' and p.proconfig=array['search_path=""']
        and p.proowner=(select proowner from pg_proc where oid=to_regprocedure('vayad_private.export_verified_personal_records()'))
        and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') =
          'f55b35f8f244775037c6b1e9c4e0b27885aa9a0d907a809a93f87c63fd301a11')
    and not exists (
      select from pg_proc p cross join lateral aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
      where p.oid in (to_regprocedure('public.export_personal_records()'),
                      to_regprocedure('vayad_private.export_verified_personal_records()'),
                      to_regprocedure('vayad_private.export_client_records()'))
        and a.grantee <> p.proowner and (a.grantee <> 'authenticated'::regrole or a.is_grantable)
    )
    -- The two parts it joins, drafts and clients, then everything else a person gave Vayad, and the source of the second.
    -- That source answers for any account it is asked about, so nobody may call it directly.
    and 3 = (select count(*) from pg_proc p join (values
        ('vayad_private.export_verified_personal_records()','c178aed66a8f44232cd0441324c5f7ab4092bb8a920ba9dcf95b7030b3003543',true),
        ('vayad_private.export_client_records()','2ca59b5e7a1c854f25d26b294c03727df118bccad7a76cb7976cebf72be8b5cf',true),
        ('vayad_private.personal_extras(uuid,text)','f61bbf56a3caf770188fc27f1c590f487e75fa0684094f7b2d98c7eaa583586b',false)
      ) part(signature,body,open) on p.oid=to_regprocedure(part.signature)
      where p.prolang=(select oid from pg_language where lanname='plpgsql')
        and p.provolatile='s' and p.proconfig=array['search_path=""']
        and p.proowner=(select proowner from pg_proc where oid=to_regprocedure('public.export_personal_records()'))
        and p.prosecdef and has_function_privilege('authenticated',p.oid,'execute') = part.open
        and not has_function_privilege('anon',p.oid,'execute')
        and encode(sha256(convert_to(p.prosrc,'UTF8')),'hex') = part.body)
    as identity_and_export,
  (select bool_and(coalesce(c.relkind='r' and c.relrowsecurity,false))
     from protected p left join pg_class c on c.oid=to_regclass(p.name)) as protected_storage,
  coalesce(not has_function_privilege('anon',to_regprocedure('public.rls_auto_enable()'),'execute')
    and not has_function_privilege('authenticated',to_regprocedure('public.rls_auto_enable()'),'execute')
    and exists(select from pg_event_trigger where evtfoid=to_regprocedure('public.rls_auto_enable()')
      and evtenabled in ('O','A')),false) as hosted_rls_guard,
  coalesce(not has_table_privilege('authenticated',to_regclass('vayad_private.subscription_entitlements'),
    'select,insert,update,delete,truncate,references,trigger')
    and not has_table_privilege('anon',to_regclass('vayad_private.subscription_entitlements'),
    'select,insert,update,delete,truncate,references,trigger')
    and not has_function_privilege('authenticated',
      to_regprocedure('vayad_private.create_workspace_for_subscriber(text,text)'),'execute')
    and not has_function_privilege('anon',
      to_regprocedure('vayad_private.create_workspace_for_subscriber(text,text)'),'execute'),false)
    as paid_access_is_private;

-- Dedicated disposable rehearsal after the restored 019 fixture and all migrations.
-- The approving owner alone needs an active grant. Leave the other manager Free.
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
values ('91000000-0000-4000-8000-000000000001','monthly',now()-interval '1 day',now()+interval '1 day');

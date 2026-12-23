-- One synthetic account for tools/verify_personal_mailboxes.py on a disposable database.
insert into auth.users(id,email,created_at) values ('d1000000-0000-4000-8000-000000000001','mailbox@example.test',now());
insert into auth.sessions(id,user_id,aal) values ('d2000000-0000-4000-8000-000000000001','d1000000-0000-4000-8000-000000000001','aal1');
-- Reminders go out only while the plan is active.
insert into vayad_private.subscription_entitlements(owner_id,plan,starts_at,valid_until)
  values ('d1000000-0000-4000-8000-000000000001','monthly',now() - interval '1 day',now() + interval '1 day');

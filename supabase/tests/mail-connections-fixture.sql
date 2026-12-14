-- Committed fixture for tools/verify_mail_connections.py (disposable CI database only).
insert into public.workspaces(id,name,created_by)
values ('98500000-0000-4000-8000-000000000001','Synthetic mailbox flow','91000000-0000-4000-8000-000000000001');
insert into public.workspace_members values
 ('98500000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000001','owner'),
 ('98500000-0000-4000-8000-000000000001','91000000-0000-4000-8000-000000000002','viewer');

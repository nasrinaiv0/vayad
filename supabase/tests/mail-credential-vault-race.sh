#!/usr/bin/env bash
set -euo pipefail

scratch=$(mktemp -d)
trap 'unlink "$scratch/first"; unlink "$scratch/second"; rmdir "$scratch"' EXIT
database=$1
workspace=98a00000-0000-4000-8000-000000000001
connection=98a00000-0000-4000-8000-000000000002

psql -d "$database" -XqAt -v ON_ERROR_STOP=1 <<SQL
insert into public.workspaces(id,name,created_by)
  values ('$workspace','Fictional refresh race','91000000-0000-4000-8000-000000000001');
insert into public.email_connections(id,workspace_id,provider,sender,token_ref)
  values ('$connection','$workspace','gmail','race@example.test','vault://mail/$connection');
insert into vayad_private.mail_credentials(workspace_id,connection_id,envelope,access_expires_at)
  values ('$workspace','$connection',decode(repeat('ab',64),'hex'),clock_timestamp()+interval '4 minutes');
SQL

claim() {
  psql -d "$database" -XqAt -v ON_ERROR_STOP=1 <<SQL
begin;
set local role vayad_mail_delivery;
select vayad_private.claim_mail_refresh('$workspace','$connection','gmail','race@example.test','$1') is not null;
-- Keep the lock held briefly so both sessions race the same credential.
select pg_sleep(0.4);
commit;
SQL
}
claim 98a00000-0000-4000-8000-000000000003 > "$scratch/first" &
first_pid=$!
claim 98a00000-0000-4000-8000-000000000004 > "$scratch/second" &
second_pid=$!
wait "$first_pid"
wait "$second_pid"
if [[ $(cat "$scratch/first" "$scratch/second" | sort | tr -d '\n') != ft ]]; then
  printf 'Expected one exclusive credential refresh claim.\n' >&2
  exit 1
fi
printf 'Two PostgreSQL sessions competed for a mail refresh. Exactly one claimed it.\n'

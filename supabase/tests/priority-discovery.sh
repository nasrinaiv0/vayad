#!/usr/bin/env bash
# Isolated CI only, after the synthetic group activation and before worker admission.
set -euo pipefail
db=vayad_snapshot_rehearsal
coproc BACKLOG { psql -qXAt -v ON_ERROR_STOP=1 -d "$db"; }
pid=$BACKLOG_PID
printf '%s\n' 'begin;' "select count(*) from (select from public.invoice_folder_memberships where invoice_id='98700000-0000-4000-8000-000000000011' for update) held;" >&"${BACKLOG[1]}"
read -r -t 10 locked <&"${BACKLOG[0]}"
[[ $locked == 2 ]]
psql -qXAt -v ON_ERROR_STOP=1 -d "$db" <<'SQL'
begin;
set local role vayad_collection_runner;
set local lock_timeout='500ms';
set local statement_timeout='5s';
set local vayad.review_missed = 'on';
do $$ begin
  if (select invoice_id from vayad_private.claim_group_collection_candidate())
      is distinct from '98700000-0000-4000-8000-000000000010'::uuid then
    raise exception 'A locked historical invoice blocked work due today';
  end if;
end $$;
rollback;
SQL
printf '%s\n' 'rollback;' '\q' >&"${BACKLOG[1]}"
wait "$pid"
echo 'Today’s work is independent of a locked overdue folder membership.'

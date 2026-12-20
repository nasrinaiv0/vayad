#!/usr/bin/env bash
# Only on the restored disposable 019 fixture, immediately before the proposed export upgrade.
set -euo pipefail
db=vayad_snapshot_rehearsal
sql() { psql -qX -v ON_ERROR_STOP=1 -d "$db" "$@"; }
sql -c 'grant execute on function public.export_personal_records() to vayad_collection_runner;'
if result=$(sql < supabase/migrations/20261219161300_verified_personal_export.sql 2>&1); then
  echo 'Unexpected legacy execution grant survived elevation' >&2
  exit 1
fi
[[ $result == *'Unexpected personal export grant'* ]] || { echo "$result" >&2; exit 1; }
sql -c 'revoke execute on function public.export_personal_records() from vayad_collection_runner;'
echo 'Rejected an unreviewed export ACL before elevation.'

#!/usr/bin/env bash
# Only on the two disposable CI databases after the verified personal export upgrade.
set -euo pipefail
db=${1:-}
[[ $db == vayad_snapshot_rehearsal || $db == vayad_cx13_clean ]] || exit 2
check() {
  local result
  result=$(
    {
      echo 'begin;'
      printf '%s\n' "$1"
      cat supabase/operations/draft-release-check.sql
      echo 'rollback;'
    } | psql -XqAt -v ON_ERROR_STOP=1 -d "$db"
  )
  [[ $result == "$2" ]] || { echo "Expected $2 for $db. Received $result" >&2; exit 1; }
}
check '' 't|t|t|t'
check "create or replace function public.export_personal_records() returns jsonb language sql stable security invoker set search_path = '' as \$\$ select '{}'::jsonb \$\$;" 'f|t|t|t'
check 'revoke usage on schema vayad_private from authenticated;' 'f|t|t|t'
check 'alter function public.export_personal_records() reset all;' 'f|t|t|t'
check 'grant execute on function vayad_private.export_verified_personal_records() to vayad_collection_runner;' 'f|t|t|t'
check "create or replace function vayad_private.export_client_records() returns jsonb language plpgsql stable security definer set search_path = '' as \$\$ begin return '{}'::jsonb; end \$\$;" 'f|t|t|t'
check 'grant execute on function vayad_private.export_client_records() to anon;' 'f|t|t|t'
check 'alter function vayad_private.export_client_records() reset all;' 'f|t|t|t'
check 'grant execute on function vayad_private.personal_extras(uuid, text) to authenticated;' 'f|t|t|t'
check "create or replace function vayad_private.personal_extras(p_owner uuid, p_section text) returns table(id uuid, record jsonb) language plpgsql stable security definer set search_path = '' as \$\$ begin end \$\$;" 'f|t|t|t'
check '' 't|t|t|t'
echo "$db contract rejects stale bodies, missing usage, configuration drift and unexpected grants."

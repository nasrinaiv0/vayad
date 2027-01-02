#!/usr/bin/env bash
# Check the release prerequisites without requiring the separate optional proposals.
set -euo pipefail
db=${1:-}
[[ $db == vayad_snapshot_rehearsal || $db == vayad_cx13_clean ]] || exit 2
psql -XqAt -v ON_ERROR_STOP=1 -d "$db" < supabase/operations/forward-migration-preflight.sql |
  awk -F '|' '
    { print }
    $1 == "OWNER_RELEASE" || $1 == "RECOVERY" || $1 == "STORE" || $1 == "DELIVERY" {
      seen[$1]++
      if ($4 != "t") { print "Missing " $1 " " $3 > "/dev/stderr"; failed=1 }
    }
    END {
      if (!seen["OWNER_RELEASE"] || !seen["RECOVERY"] || !seen["STORE"] || !seen["DELIVERY"]) { print "Missing release preflight section" > "/dev/stderr"; failed=1 }
      exit failed
    }'

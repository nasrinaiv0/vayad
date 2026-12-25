#!/usr/bin/env bash
# Give the next steps the public sign-in key that vayad.nasrinai.com serves to every visitor. It isn't a secret.
# Usage: site-key.sh NAME_OF_THE_VARIABLE
set -euo pipefail
key=$(curl --fail --silent --show-error --proto '=https' --max-time 30 --retry 3 https://vayad.nasrinai.com/vayad-auth.json |
  python3 -c 'import json, sys; print(json.load(sys.stdin)["publishable"])')
if [[ ! $key =~ ^sb_publishable_[A-Za-z0-9_-]+$ ]]; then
  echo "The live site didn't give a public sign-in key." >&2
  exit 1
fi
echo "$1=$key" >> "$GITHUB_ENV"

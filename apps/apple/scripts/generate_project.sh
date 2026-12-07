#!/usr/bin/env bash
# Generate the Xcode project with the same verified tool locally and in CI.
set -euo pipefail

project_dir=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
version=2.49.0
expected_sha256=ae5598b33a19ad1e23e775d6648f97375c3529c970905f489358a21055b65e53
scratch=$(mktemp -d)
trap 'rm -rf -- "$scratch"' EXIT

curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 90   "https://github.com/yonaskolb/XcodeGen/releases/download/$version/xcodegen.zip"   --output "$scratch/xcodegen.zip"
printf '%s  %s\n' "$expected_sha256" "$scratch/xcodegen.zip" | shasum -a 256 --check --status
unzip -q "$scratch/xcodegen.zip" -d "$scratch"
generator="$scratch/xcodegen/bin/xcodegen"
"$generator" --version
cd "$project_dir"
"$generator" generate --spec project.yml

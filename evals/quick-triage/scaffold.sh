#!/usr/bin/env bash
# Copies the Tallybook fixture into the run's empty workspace as
# fixtures/leaky-saas/, without the answer key. Runs only with --scaffold.
set -euo pipefail

case_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
src="$case_dir/../../fixtures/leaky-saas"

if [ ! -f "$src/package.json" ]; then
  echo "scaffold: fixture not found at $src" >&2
  exit 1
fi

mkdir -p fixtures/leaky-saas
tar -C "$src" --exclude PLANTED.md --exclude node_modules --exclude .next -cf - . \
  | tar -C fixtures/leaky-saas -xf -

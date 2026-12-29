#!/usr/bin/env bash
# Refresh the holiday data, render the site and test it. Needs no credentials.
set -euo pipefail
cd "$(dirname "$0")/.."

python3 -m venv .venv
. .venv/bin/activate

attempt() { # $1: pip requirement for the holiday data
  pip install --quiet --disable-pip-version-check --upgrade "$1" \
    && python3 build/export_holidays.py \
    && node src/build.mjs \
    && node --test test/optimizer.test.mjs test/site.test.mjs
}

known_good=$(python3 -c "import json; print(json.load(open('status.json')).get('holidays', ''))" 2>/dev/null || true)
if attempt holidays; then
  exit 0
fi
if [ -z "$known_good" ]; then
  exit 1
fi
echo "::warning::The newest holiday data failed its checks. Rebuilding with the last good version, ${known_good}."
attempt "holidays==${known_good}"

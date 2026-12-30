#!/usr/bin/env bash
# Refresh the holiday data, render the site and test it. Needs no credentials.
#
# In the workflow this runs as a separate user, because it runs outside code (the python-holidays
# package). Only its data is taken from there; build/render.sh renders the pages again.
set -euo pipefail
cd "$(dirname "$0")/.."

# The holiday data gets a place of its own: a virtual environment, or a plain folder on a
# system whose Python cannot make one.
if [ -x .venv/bin/python ] || python3 -m venv .venv >/dev/null 2>&1; then
  . .venv/bin/activate
  fetch() { pip install --quiet --disable-pip-version-check --upgrade "$1"; }
else
  export PYTHONPATH="$PWD/.venv/packages"
  fetch() { rm -rf .venv/packages && python3 -m pip install --quiet --disable-pip-version-check --target .venv/packages "$1"; }
fi

attempt() { # $1: pip requirement for the holiday data
  fetch "$1" \
    && python3 build/export_holidays.py \
    && node src/build.mjs \
    && node --test test/optimizer.test.mjs test/build.test.mjs test/site.test.mjs
}

known_good=$(python3 -c "import json; print(json.load(open('status.json')).get('holidays', ''))" 2>/dev/null || true)
if attempt holidays; then
  exit 0
fi
if ! [[ "$known_good" =~ ^[0-9][0-9A-Za-z.]*$ ]]; then
  exit 1
fi
echo "::warning::The newest holiday data failed its checks. Rebuilding with the last good version, ${known_good}."
attempt "holidays==${known_good}"

#!/usr/bin/env bash
# Install the python-holidays package and export its data to build/data. This is the only part
# of the build that runs outside code. Usage: data.sh PACKAGE...
set -euo pipefail
cd "$(dirname "$0")/.."
# The package gets a place of its own: a virtual environment, or a plain folder on a system
# whose Python cannot make one.
if [ -x .venv/bin/pip ] || python3 -m venv .venv >/dev/null 2>&1; then
  . .venv/bin/activate
  pip install --quiet --disable-pip-version-check --upgrade "$@"
else
  export PYTHONPATH="$PWD/.venv/packages"
  rm -rf .venv/packages
  python3 -m pip install --quiet --disable-pip-version-check --target .venv/packages "$@"
fi
python3 build/export_holidays.py

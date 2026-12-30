#!/usr/bin/env bash
# Build the site from the newest holiday data. If that does not work out, for whatever reason,
# build it from the last data that did (status.json names it), so that a broken release never
# stops the site. Needs no credentials.
#
# build.sh            on your own computer
# build.sh --isolate  in the workflow: see build/attempt.sh
set -euo pipefail
cd "$(dirname "$0")/.."

# Every attempt is a process of its own and starts from nothing.
if bash build/attempt.sh "${1:---local}" 1 holidays; then exit 0; fi

known_good=$(python3 -c "
import json, re
status = json.load(open('status.json'))
for name, version in [('holidays', status['holidays']), *status.get('with', {}).items()]:
    if re.fullmatch('[a-z0-9][a-z0-9-]{0,39}', name) and re.fullmatch('[0-9][0-9A-Za-z.]{0,39}', version):
        print(f'{name}=={version}')" 2>/dev/null || true)
case "$known_good" in holidays==*) ;; *) exit 1 ;; esac
echo "::warning::The newest holiday data did not get through. Building from the last good version," $known_good
# shellcheck disable=SC2086 # one word per package
if bash build/attempt.sh "${1:---local}" 2 $known_good; then exit 0; fi
# The packages that holidays needs may have to be newer than they were then.
exec bash build/attempt.sh "${1:---local}" 3 "${known_good%%[[:space:]]*}"

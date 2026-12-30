#!/usr/bin/env bash
# Take the holiday data from the build user and render the site with this repository's own code.
#
# build/build.sh runs outside code, the python-holidays package, as a separate user in a closed-off
# view of the machine (build/isolate.sh). All that is taken from that run is its data: the bytes
# of meta.json and of one file per country. They are checked (src/check.mjs), and the pages are
# rendered and tested again here, so nothing that outside code wrote is published as it is.
# Needs no credentials.
set -euo pipefail
job_path=$PATH
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; export PATH # system programs first
node=$(command -v node || PATH=$job_path command -v node) || { echo "::error::Node.js was not found."; exit 1; }
cd "$(dirname "$0")/.."
user=builder
from="/home/${user}/site/build/data"

# 1. Nothing the build started may still be running, now or later.
sudo -u "$user" kill -KILL -1 2>/dev/null || true # every process of that user, in one step
for _ in 1 2 3 4 5 6 7 8 9 10; do
  pgrep -u "$user" >/dev/null || break
  sleep 0.5
done
if pgrep -u "$user" >/dev/null; then
  echo "::error::The build left programs running."
  exit 1
fi
sudo crontab -r -u "$user" 2>/dev/null || true

# 2. Take its data. Each file is read as that user, so only what that user may read can arrive,
#    and written here as a plain file of at most 20 MB. (The time limit is for a file that is
#    no file but a pipe, which would never finish.)
take() { sudo -u "$user" timeout 60 head -c 20000000 -- "${from}/$1" > "build/data/$1"; }
rm -rf build/data dist
mkdir -p build/data/countries
take meta.json
python3 -I -c "
import json, re
codes = json.load(open('build/data/meta.json', encoding='utf-8'))['countries']
assert isinstance(codes, list) and 0 < len(codes) <= 400 and all(isinstance(c, str) and re.fullmatch('[A-Z]{2}', c) for c in codes)
print('\n'.join(codes))" > build/data/codes.txt
while read -r code; do
  take "countries/${code}.json"
done < build/data/codes.txt
rm build/data/codes.txt

# 3. Render and test with this repository's own code.
"$node" src/build.mjs
"$node" --test test/optimizer.test.mjs test/build.test.mjs test/site.test.mjs

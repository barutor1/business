#!/usr/bin/env bash
# One attempt to build the site: get the holiday data, render the pages from it, test them.
# Usage: attempt.sh --local|--isolate NUMBER PACKAGE...
#
# The data comes from the python-holidays package, the only outside code of this project. With
# --isolate it runs as a user made for this attempt, on a copy of the code, in a closed-off view
# of the machine (build/isolate.sh). All that is taken from there is the bytes of meta.json and
# of one file per country. src/build.mjs checks them field by field before it renders anything.
set -euo pipefail
cd "$(dirname "$0")/.."
mode=$1 number=$2; shift 2
rm -rf build/data dist
mkdir -p build/data/countries

if [ "$mode" != --isolate ]; then
  bash build/data.sh "$@"
  node src/build.mjs
  exec node --test test/optimizer.test.mjs test/build.test.mjs test/site.test.mjs
fi

job_path=$PATH
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; export PATH # system programs first
node=$(command -v node || PATH=$job_path command -v node) || { echo "::error::Node.js was not found."; exit 1; }
user="builder${number}"
home="/home/${user}"

# 1. Run the outside code, for ten minutes at most. What it prints is marked line by line, so
#    that none of it is taken for a command to the runner.
sudo useradd --create-home "$user"
sudo cp -r . "${home}/site"
sudo rm -rf "${home}/site/.git"
sudo chown -R "${user}:" "${home}/site"
sudo env "PATH=$job_path" timeout -k 10 600 bash build/isolate.sh "$user" \
  env -i HOME="$home" PATH="$job_path" LANG=C.UTF-8 bash "${home}/site/build/data.sh" "$@" 2>&1 \
  | sed -u 's/\r/ /g; s/##\[/# #[/g; s/^/| /'

# 2. Nothing it started may still be running, now or later.
sudo -u "$user" kill -KILL -- -1 2>/dev/null || true # every process of that user, in one step
for _ in 1 2 3 4 5 6 7 8 9 10; do
  pgrep -u "$user" >/dev/null || break
  sleep 0.5
done
if pgrep -u "$user" >/dev/null; then
  echo "::error::The data export left programs running."
  exit 1
fi
sudo crontab -r -u "$user" 2>/dev/null || true

# 3. Take its data. Each file is read as that user, so only what that user may read can arrive,
#    and written here as a plain file of at most 20 MB. (The time limit is for a file that is
#    no file but a pipe, which would never finish.)
take() { sudo -u "$user" timeout 60 head -c 20000000 -- "${home}/site/build/data/$1" > "build/data/$1"; }
take meta.json
codes=$(python3 -I -c "
import json, re
codes = json.load(open('build/data/meta.json', encoding='utf-8'))['countries']
assert isinstance(codes, list) and 0 < len(codes) <= 400 and all(isinstance(c, str) and re.fullmatch('[A-Z]{2}', c) for c in codes)
print('\n'.join(codes))")
for code in $codes; do take "countries/${code}.json"; done

# 4. Check it, render and test with this repository's own code.
timeout -k 10 600 "$node" src/build.mjs
timeout -k 10 600 "$node" --test test/optimizer.test.mjs test/build.test.mjs test/site.test.mjs

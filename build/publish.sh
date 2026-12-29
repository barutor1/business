#!/usr/bin/env bash
# Publish dist/ to the gh-pages branch, record the run on the main branch, keep the schedule
# alive and tell search engines what changed. Needs GH_TOKEN and GITHUB_REPOSITORY.
set -euo pipefail
cd "$(dirname "$0")/.."

remote="${PUBLISH_REMOTE:-https://x-access-token:${GH_TOKEN}@github.com/${GITHUB_REPOSITORY}.git}"
api="https://api.github.com/repos/${GITHUB_REPOSITORY}"
site=$(cat build/data/site.txt)
version=$(.venv/bin/python -c "import holidays; print(holidays.__version__)")
bot=(-c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com")
changed=build/data/changed.txt

# 1. The site is one fresh commit on gh-pages, pushed only when a file differs.
pages() { git -C dist -c gc.auto=0 -c maintenance.auto=false "${bot[@]}" "$@"; } # no background clean-up racing us
rm -rf dist/.git
pages init -q -b gh-pages
pages add -A
pages commit -q -m "Publish site (holidays ${version})"
if pages fetch -q --depth 1 "$remote" gh-pages 2>/dev/null; then
  pages diff --name-only FETCH_HEAD HEAD -- '*.html' | sed -n 's#\(^\|/\)index\.html$#\1#p' | sed "s#^#${site}/#" > "$changed"
  if pages diff --quiet FETCH_HEAD HEAD; then
    echo "Site unchanged."
  else
    pages push -q --force "$remote" gh-pages
    echo "Site published: $(wc -l < "$changed") pages changed."
  fi
else
  cp build/data/urls.txt "$changed"
  pages push -q --force "$remote" gh-pages
  echo "Site published for the first time."
fi
rm -rf dist/.git

# 2. Tell IndexNow search engines (Bing, Yandex, Seznam, Naver, Yep) which pages changed.
#    Until one submission has succeeded, every page is sent, so a site that goes live later
#    (for example when GitHub Pages is switched on) is still announced in full.
indexed=$(python3 -c "import json; print(json.load(open('status.json')).get('indexed', False))" 2>/dev/null || echo False)
if [ "$indexed" != "True" ]; then cp build/data/urls.txt "$changed"; fi
if [ -s "$changed" ]; then
  if python3 build/indexnow.py "$site" "$changed"; then indexed=True; else indexed=False; fi
fi

# 3. Record the run. The version stored here is the fallback if a later data release is broken.
python3 - "$version" "$site" "$indexed" <<'PY'
import datetime, json, sys
status = {"lastRun": datetime.date.today().isoformat(), "holidays": sys.argv[1], "site": sys.argv[2],
          "pages": sum(1 for _ in open("build/data/urls.txt")), "indexed": sys.argv[3] == "True"}
open("status.json", "w").write(json.dumps(status, indent=2) + "\n")
PY
if ! git diff --quiet -- status.json; then
  git "${bot[@]}" commit -q -m "Record build status" -- status.json
  git push -q "$remote" "HEAD:$(git rev-parse --abbrev-ref HEAD)" || echo "::warning::Could not record the build status."
fi

# 4. GitHub switches schedules off after 60 quiet days; enabling the workflow again resets that.
#    Also ask for GitHub Pages to be switched on, which only works where the token may do so.
call() { curl -fsS -o /dev/null -H "Authorization: Bearer ${GH_TOKEN}" -H "Accept: application/vnd.github+json" "$@"; }
call -X PUT "${api}/actions/workflows/site.yml/enable" || echo "::warning::Could not re-enable the schedule."
call -X POST "${api}/pages" -d '{"source":{"branch":"gh-pages","path":"/"}}' 2>/dev/null || true

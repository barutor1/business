#!/usr/bin/env bash
# Publish dist/ to the gh-pages branch, record the run on the main branch, keep the schedule
# alive and tell search engines what changed. Needs GH_TOKEN and GITHUB_REPOSITORY.
#
# dist/ and build/data/ were written by the build, which runs outside code. Here they are
# plain data: checked, copied and committed, never executed.
set -euo pipefail
cd "$(dirname "$0")/.."

api="https://api.github.com/repos/${GITHUB_REPOSITORY}"
if [ -n "${PUBLISH_REMOTE:-}" ]; then # a rehearsal against some other repository
  remote="$PUBLISH_REMOTE"
else # the token travels in a header for github.com only, never in an address or a saved setting
  remote="https://github.com/${GITHUB_REPOSITORY}.git"
  GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.https://github.com/.extraheader" GIT_CONFIG_VALUE_0
fi
bot=(-c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com")
changed=build/data/changed.txt

find dist build/data -type l -delete
site=$(head -n 1 build/data/site.txt)
version=$(python3 -c "import json; print(json.load(open('build/data/meta.json'))['holidaysVersion'])")
if ! [[ "$site" =~ ^https?://[A-Za-z0-9._/:-]+$ && "$version" =~ ^[0-9][0-9A-Za-z.]*$ && -f dist/index.html && -s build/data/urls.txt ]]; then
  echo "::error::The build did not leave a usable site behind."
  exit 1
fi

# 1. The site is one fresh commit on gh-pages, pushed only when a file differs.
pages() { git -C dist -c gc.auto=0 -c maintenance.auto=false "${bot[@]}" "$@"; } # no background clean-up racing us
rm -rf dist/.git
pages init -q -b gh-pages
pages add -A
pages commit -q -m "Publish site (holidays ${version})"
if pages fetch -q --depth 1 "$remote" gh-pages 2>/dev/null; then
  pages diff --name-only FETCH_HEAD HEAD -- '*.html' \
    | awk -v site="$site" '/(^|\/)index\.html$/ { sub(/index\.html$/, ""); print site "/" $0 }' > "$changed"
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

# 3. Record the run: the data version (the fallback if a later release is broken) and the
#    page addresses handed out so far (so that none of them ever changes).
python3 - "$version" "$site" "$indexed" <<'PY'
import datetime, json, os, re, sys
status = {"lastRun": datetime.date.today().isoformat(), "holidays": sys.argv[1], "site": sys.argv[2],
          "pages": sum(1 for _ in open("build/data/urls.txt")), "indexed": sys.argv[3] == "True"}
open("status.json", "w").write(json.dumps(status, indent=2) + "\n")

new = "build/data/slugs.json"
if os.path.isfile(new) and os.path.getsize(new) < 2_000_000:
    text = open(new, encoding="utf-8").read()
    slugs = json.loads(text)
    groups = [slugs.get("countries"), slugs.get("regions")]
    if set(slugs) == {"countries", "regions"} and all(
        isinstance(group, dict) and all(
            re.fullmatch(r"[A-Za-z-]{2,5}", name) and isinstance(places, dict) and all(
                isinstance(place, str) and len(place) < 40 and isinstance(slug, str)
                and re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug) and len(slug) < 80
                for place, slug in places.items())
            for name, places in group.items())
        for group in groups):
        os.makedirs("data", exist_ok=True)
        open("data/slugs.json", "w", encoding="utf-8").write(text)
PY
git add -- status.json data/slugs.json
if ! git diff --cached --quiet; then
  git "${bot[@]}" commit -q -m "Record build status"
  git push -q "$remote" "HEAD:$(git rev-parse --abbrev-ref HEAD)" || echo "::warning::Could not record the build status."
fi

# 4. GitHub switches schedules off after 60 quiet days; enabling the workflow again resets that.
#    Also ask for GitHub Pages to be switched on, which only works where the token may do so.
call() { curl -fsS -o /dev/null -H "Authorization: Bearer ${GH_TOKEN}" -H "Accept: application/vnd.github+json" "$@"; }
call -X PUT "${api}/actions/workflows/site.yml/enable" || echo "::warning::Could not re-enable the schedule."
call -X POST "${api}/pages" -d '{"source":{"branch":"gh-pages","path":"/"}}' 2>/dev/null || true

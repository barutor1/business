#!/usr/bin/env bash
# Publish dist/ to the gh-pages branch, see to it that the site goes live, tell search engines
# what changed and record the run on the main branch. Needs GH_TOKEN and GITHUB_REPOSITORY.
#
# dist/ was rendered by this repository's own code (build/attempt.sh) from checked data. Here
# it is still handled as plain data: cleaned, copied and committed, never executed.
set -euo pipefail
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin; export PATH # system programs only
cd "$(dirname "$0")/.."

if [ -n "${PUBLISH_REMOTE:-}" ]; then # a rehearsal against some other repository
  remote="$PUBLISH_REMOTE"
else # the token travels in a header for github.com only: never in an address, a saved setting or a command line
  remote="https://github.com/${GITHUB_REPOSITORY}.git"
  GIT_CONFIG_VALUE_0="Authorization: Basic $(printf 'x-access-token:%s' "$GH_TOKEN" | base64 | tr -d '\n')"
  export GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0="http.https://github.com/.extraheader" GIT_CONFIG_VALUE_0
fi
# Whatever a folder contains, git runs no hook, no file watcher and no submodule step for it.
safe=(-c core.hooksPath=/dev/null -c core.fsmonitor=false -c submodule.recurse=false -c protocol.ext.allow=never
  -c user.name="github-actions[bot]" -c user.email="41898282+github-actions[bot]@users.noreply.github.com")
changed=build/data/changed.txt

# Only plain files and folders are published: no links, no pipes, nothing of git's own.
python3 -I build/clean.py dist build/data
site=$(head -n 1 build/data/site.txt)
version=$(python3 -I -c "import json; print(json.load(open('build/data/meta.json'))['holidaysVersion'])")
if ! [[ "$site" =~ ^https?://[A-Za-z0-9._~/:%@+,-]+$ && "$version" =~ ^[0-9][0-9A-Za-z.]*$ && -f dist/index.html && -s build/data/urls.txt ]]; then
  echo "::error::The build did not leave a usable site behind."
  exit 1
fi

# 1. The site is one fresh commit on gh-pages, pushed only when a file differs.
pages() { git -C dist -c gc.auto=0 -c maintenance.auto=false "${safe[@]}" "$@"; } # no background clean-up racing us
pages init -q -b gh-pages --template= --object-format=sha1 # GitHub stores SHA-1, whatever a later git makes by default
found=0
pages ls-remote --exit-code "$remote" refs/heads/gh-pages >/dev/null 2>&1 || found=$?
if [ "$found" -eq 0 ]; then
  pages fetch -q --no-recurse-submodules --depth 1 "$remote" gh-pages
  if [ ! -e dist/CNAME ] && pages cat-file -e FETCH_HEAD:CNAME 2>/dev/null; then # a domain entered in GitHub's settings
    pages show FETCH_HEAD:CNAME > dist/CNAME
    echo "::warning::GitHub Pages has a domain of its own set for this site. Put it in site.config.json (siteUrl) too, so that the links fit it."
  fi
elif [ "$found" -ne 2 ]; then # 2: the branch does not exist yet
  echo "::error::Could not reach the repository to compare the site."
  exit 1
fi
rm -f dist/version.txt
pages add -A
name=$(pages write-tree) # the name of exactly this content; the same content always has the same name
echo "$name" > dist/version.txt
pages add version.txt
pages commit -q -m "Publish site (holidays ${version})"
pushed=pushed # for live.py: is this version new to GitHub?
if [ "$found" -eq 2 ]; then
  cp build/data/urls.txt "$changed"
  pages push -q --force "$remote" gh-pages
  echo "Site published for the first time."
else
  # --no-renames: a page that moved is listed under its old address too
  pages diff --name-only --no-renames FETCH_HEAD HEAD -- '*.html' \
    | awk -v site="$site" '/(^|\/)index\.html$/ { sub(/index\.html$/, ""); print site "/" $0 }' > "$changed"
  if pages diff --quiet FETCH_HEAD HEAD; then
    pushed=
    echo "Site unchanged."
  else
    pages push -q --force "$remote" gh-pages
    echo "Site published: $(wc -l < "$changed") pages changed."
  fi
fi
rm -rf dist/.git

# 2. See to it that the web address serves this version, then tell IndexNow search engines (Bing,
#    Yandex, Seznam, Naver, Yep) which pages changed. Until one submission has succeeded, every
#    page is sent, so a site that goes live later (for example when GitHub Pages is switched on)
#    is still announced in full.
live=False
if python3 -I build/live.py "$site" "$name" $pushed; then live=True; fi
indexed=$(python3 -I -c "import json; print(json.load(open('status.json')).get('indexed', False))" 2>/dev/null || echo False)
if [ "$indexed" != "True" ]; then cp build/data/urls.txt "$changed"; fi
if [ -s "$changed" ]; then
  if [ "$live" = True ] && python3 -I build/indexnow.py "$site" "$changed"; then indexed=True; else indexed=False; fi
fi

# 3. Record the run: the data version (the fallback if a later release is broken) and the
#    page addresses handed out so far (so that none of them ever changes). When the branch was
#    changed in the meantime, the record goes on top of that change.
python3 -I build/record.py "$version" "$site" "$indexed"
branch=$(git rev-parse --abbrev-ref HEAD)
for try in 1 2 3; do
  git "${safe[@]}" add -- status.json
  if [ -f data/slugs.json ]; then git "${safe[@]}" add -- data/slugs.json; fi
  if git "${safe[@]}" diff --cached --quiet; then break; fi # nothing new to record
  git "${safe[@]}" commit -q -m "Record build status"
  if git "${safe[@]}" push -q "$remote" "HEAD:$branch"; then break; fi
  if [ "$try" = 3 ] || ! git "${safe[@]}" fetch -q --no-recurse-submodules --depth 1 "$remote" "$branch"; then
    echo "::warning::Could not record the build status."
    break
  fi
  git "${safe[@]}" reset -q FETCH_HEAD # the files stay as they are, only the two above are added again
done

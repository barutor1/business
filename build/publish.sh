#!/usr/bin/env bash
# Publish dist/ to the gh-pages branch, record the run on the main branch and tell search
# engines what changed. Needs GH_TOKEN and GITHUB_REPOSITORY.
#
# dist/ was rendered by this repository's own code (build/render.sh) from checked data. Here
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
find dist build/data ! -type f ! -type d -delete
find dist build/data -name '.git*' -prune -exec rm -rf -- {} +
site=$(head -n 1 build/data/site.txt)
version=$(python3 -I -c "import json; print(json.load(open('build/data/meta.json'))['holidaysVersion'])")
if ! [[ "$site" =~ ^https?://[A-Za-z0-9._/:-]+$ && "$version" =~ ^[0-9][0-9A-Za-z.]*$ && -f dist/index.html && -s build/data/urls.txt ]]; then
  echo "::error::The build did not leave a usable site behind."
  exit 1
fi

# 1. The site is one fresh commit on gh-pages, pushed only when a file differs.
pages() { git -C dist -c gc.auto=0 -c maintenance.auto=false "${safe[@]}" "$@"; } # no background clean-up racing us
pages init -q -b gh-pages --template= --object-format=sha1 # GitHub stores SHA-1, whatever a later git makes by default
pages add -A
pages commit -q -m "Publish site (holidays ${version})"
found=0
pages ls-remote --exit-code --heads "$remote" gh-pages >/dev/null 2>&1 || found=$?
if [ "$found" -eq 0 ]; then
  pages fetch -q --no-recurse-submodules --depth 1 "$remote" gh-pages
  # --no-renames: a page that moved is listed under its old address too
  pages diff --name-only --no-renames FETCH_HEAD HEAD -- '*.html' \
    | awk -v site="$site" '/(^|\/)index\.html$/ { sub(/index\.html$/, ""); print site "/" $0 }' > "$changed"
  if pages diff --quiet FETCH_HEAD HEAD; then
    echo "Site unchanged."
  else
    pages push -q --force "$remote" gh-pages
    echo "Site published: $(wc -l < "$changed") pages changed."
  fi
elif [ "$found" -eq 2 ]; then # the branch does not exist yet
  cp build/data/urls.txt "$changed"
  pages push -q --force "$remote" gh-pages
  echo "Site published for the first time."
else
  echo "::error::Could not reach the repository to compare the site."
  exit 1
fi
rm -rf dist/.git

# 2. Tell IndexNow search engines (Bing, Yandex, Seznam, Naver, Yep) which pages changed.
#    Until one submission has succeeded, every page is sent, so a site that goes live later
#    (for example when GitHub Pages is switched on) is still announced in full.
indexed=$(python3 -I -c "import json; print(json.load(open('status.json')).get('indexed', False))" 2>/dev/null || echo False)
if [ "$indexed" != "True" ]; then cp build/data/urls.txt "$changed"; fi
if [ -s "$changed" ]; then
  if python3 -I build/indexnow.py "$site" "$changed"; then indexed=True; else indexed=False; fi
fi

# 3. Record the run: the data version (the fallback if a later release is broken) and the
#    page addresses handed out so far (so that none of them ever changes).
python3 -I build/record.py "$version" "$site" "$indexed"
git "${safe[@]}" add -- status.json
if [ -f data/slugs.json ]; then git "${safe[@]}" add -- data/slugs.json; fi
if ! git "${safe[@]}" diff --cached --quiet; then
  git "${safe[@]}" commit -q -m "Record build status"
  git "${safe[@]}" push -q "$remote" "HEAD:$(git rev-parse --abbrev-ref HEAD)" || echo "::warning::Could not record the build status."
fi

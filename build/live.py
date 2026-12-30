#!/usr/bin/env python3
"""Make sure that the web address serves the site that was just published.

GitHub documents that a push made with a workflow's own token does not rebuild a Pages site. In
practice it does, but nothing here should depend on that: every version of the site carries its
name in version.txt, and as long as the address answers with an old name, a rebuild is requested.
A rebuild that failed is asked for again by the next run for the same reason.

The first look comes three minutes after a push. By then an automatic rebuild is done, which a
request would only get in the way of, and GitHub's cache would keep an earlier, old answer for
ten minutes.

Usage: live.py SITE NAME [pushed], with GH_TOKEN and GITHUB_REPOSITORY. Exit code 0 when it is live.
"""
import os
import sys
import time
import urllib.error
import urllib.request

site, name, pushed = sys.argv[1], sys.argv[2], "pushed" in sys.argv[3:]
api = os.environ.get("GITHUB_API_URL") or "https://api.github.com"
repo, token = os.environ.get("GITHUB_REPOSITORY"), os.environ.get("GH_TOKEN")
wait = int(os.environ.get("LIVE_WAIT", "900"))  # seconds; GitHub gives a deployment ten minutes


def serving():
    """Does the address answer with this version?"""
    try:
        with urllib.request.urlopen(f"{site}/version.txt", timeout=20) as answer:
            return answer.read(200).decode("ascii", "replace").strip() == name
    except (OSError, ValueError):  # not there yet, or no connection
        return False


def github(method, path):
    """HTTP status of a call to GitHub, or 0 when there was no answer."""
    request = urllib.request.Request(f"{api}/repos/{repo}/{path}", method=method, headers={
        "Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return answer.status
    except urllib.error.HTTPError as err:
        return err.code
    except (OSError, ValueError):
        return 0


if not pushed and serving():
    print("The site is live and up to date.")
    sys.exit(0)
if not repo or not token:
    sys.exit("Not checked further: no access to GitHub.")
if github("GET", "pages") == 404:
    print("::notice::GitHub Pages is not switched on. Make the repository public, then: Settings, Pages, "
          "Deploy from a branch, gh-pages.")
    sys.exit(1)

started, asked = time.monotonic(), None
time.sleep(min(180, wait) if pushed else 0)
while not serving():
    elapsed = time.monotonic() - started
    if elapsed >= wait:
        print("::warning::The new version is published, but its address does not show it yet. The next run checks again.")
        sys.exit(1)
    if asked is None or elapsed - asked >= 300:  # and again after five minutes, should the first one get lost
        print(f"Asked GitHub Pages for a rebuild (answer {github('POST', 'pages/builds')}).", flush=True)
        asked = elapsed
    time.sleep(min(30, max(1, wait - elapsed)))
print(f"The new version is live after {time.monotonic() - started:.0f} s.")

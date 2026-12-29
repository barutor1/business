#!/usr/bin/env python3
"""Submit changed pages to IndexNow. Never fails the build: search engines can wait."""
import json
import pathlib
import sys
import time
import urllib.parse
import urllib.request

site, changed = sys.argv[1], sys.argv[2]
key = json.loads((pathlib.Path(__file__).resolve().parent.parent / "site.config.json").read_text()).get("indexNowKey")
urls = [u.strip() for u in open(changed) if u.strip()]
if not key or not urls:
    sys.exit("IndexNow: nothing to send.")

key_url = f"{site}/{key}.txt"
for _ in range(20):  # the engines fetch the key file, so wait until the new site is live
    try:
        if urllib.request.urlopen(key_url, timeout=20).read().decode().strip() == key:
            break
    except Exception:
        pass
    time.sleep(30)
else:
    sys.exit(f"IndexNow: {key_url} is not reachable (is GitHub Pages switched on?), skipped.")

host = urllib.parse.urlparse(site).netloc
for start in range(0, len(urls), 10000):
    body = json.dumps({"host": host, "key": key, "keyLocation": key_url, "urlList": urls[start:start + 10000]}).encode()
    request = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                                     headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        print("IndexNow:", urllib.request.urlopen(request, timeout=60).status, f"for {len(urls[start:start + 10000])} pages")
    except Exception as err:
        print("IndexNow failed:", err)

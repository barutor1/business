#!/usr/bin/env python3
"""Submit pages to IndexNow. Exit code 0 only when every batch was accepted."""
import json
import os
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
if not site.startswith("https://"):
    sys.exit("IndexNow: not a public site, skipped.")

key_url = f"{site}/{key}.txt"
for _ in range(int(os.environ.get("INDEXNOW_TRIES", "6"))):  # engines fetch the key file: wait until the site is live
    try:
        if urllib.request.urlopen(key_url, timeout=20).read().decode().strip() == key:
            break
    except Exception:
        pass
    time.sleep(30)
else:
    sys.exit(f"IndexNow: {key_url} is not reachable (is GitHub Pages switched on?), skipped.")

host, failed = urllib.parse.urlparse(site).netloc, False
for start in range(0, len(urls), 10000):
    batch = urls[start:start + 10000]
    body = json.dumps({"host": host, "key": key, "keyLocation": key_url, "urlList": batch}).encode()
    request = urllib.request.Request("https://api.indexnow.org/indexnow", data=body,
                                     headers={"Content-Type": "application/json; charset=utf-8"})
    try:
        print("IndexNow:", urllib.request.urlopen(request, timeout=60).status, f"for {len(batch)} pages")
    except Exception as err:
        failed = True
        print("IndexNow failed:", err)
sys.exit(1 if failed else 0)

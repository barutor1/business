#!/usr/bin/env python3
"""Record a finished run in status.json and add new page addresses to data/slugs.json.

Called by publish.sh with the data version, the site address and whether search engines
were told. build/data/slugs.json comes from the build, so it is only accepted when it keeps
every address that is already recorded and adds nothing but well-formed new ones.
"""
import datetime
import json
import os
import re
import sys

version, site, indexed = sys.argv[1], sys.argv[2], sys.argv[3] == "True"
status = {"lastRun": datetime.date.today().isoformat(), "holidays": version, "site": site,
          "pages": sum(1 for _ in open("build/data/urls.txt")), "indexed": indexed}
with open("status.json", "w") as out:
    out.write(json.dumps(status, indent=2) + "\n")

NEW, KEPT = "build/data/slugs.json", "data/slugs.json"
RESERVED = {"about", "api", "assets", "ics"}  # the same rules as okSlug in src/build.mjs


def well_formed(slugs):
    if not isinstance(slugs, dict) or set(slugs) != {"countries", "regions"}:
        return False
    for group in slugs.values():
        if not isinstance(group, dict):
            return False
        for name, places in group.items():
            if not re.fullmatch(r"[A-Za-z-]{2,5}", name) or not isinstance(places, dict):
                return False
            for place, slug in places.items():
                if not (isinstance(place, str) and 0 < len(place) < 40 and isinstance(slug, str) and len(slug) < 80
                        and re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug)
                        and slug not in RESERVED and not re.fullmatch(r"\d{4}", slug)):
                    return False
            if len(set(places.values())) != len(places):
                return False
    return True


def keeps(new, old):
    return all(new[group].get(name, {}).get(place) == slug
               for group in ("countries", "regions")
               for name, places in old.get(group, {}).items()
               for place, slug in places.items())


if os.path.isfile(NEW) and not os.path.islink(NEW) and os.path.getsize(NEW) < 2_000_000:
    try:
        text = open(NEW, encoding="utf-8").read()
        new = json.loads(text)
        old = json.load(open(KEPT, encoding="utf-8")) if os.path.isfile(KEPT) else {}
        if well_formed(new) and keeps(new, old if isinstance(old, dict) else {}):
            os.makedirs("data", exist_ok=True)
            with open(KEPT, "w", encoding="utf-8") as out:
                out.write(text)
        else:
            print("::warning::The page addresses from this build were not accepted.")
    except (OSError, ValueError) as err:
        print(f"::warning::The page addresses from this build could not be read: {err}")

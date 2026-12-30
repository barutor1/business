#!/usr/bin/env python3
"""Record a finished run in status.json and add new page addresses to data/slugs.json.

Called by publish.sh with the data version, the site address and whether search engines
were told. build/data/slugs.json is only accepted when it keeps every address that is already
recorded and adds nothing but well-formed new ones, by the same rules as src/slugs.mjs and
src/build.mjs. It is stored as this script writes it out, never as it was received.
"""
import datetime
import json
import os
import re
import sys
import unicodedata

version, site, indexed = sys.argv[1], sys.argv[2], sys.argv[3] == "True"


def packages():
    """The packages that were installed with this version of the data, for build/build.sh."""
    try:
        listed = json.load(open("build/data/meta.json", encoding="utf-8")).get("with")
    except (OSError, ValueError, AttributeError):
        listed = None
    if not isinstance(listed, dict) or len(listed) > 20:
        return {}
    return {name: number for name, number in listed.items() if isinstance(number, str) and name != "holidays"
            and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,39}", name) and re.fullmatch(r"[0-9][0-9A-Za-z.]{0,39}", number)}


def sponsors():
    """The GitHub Sponsors page this build links to, for the next one, should it not be able to tell."""
    try:
        name = open("build/data/sponsors.txt", encoding="utf-8").read(100).strip()
    except (OSError, ValueError):
        return ""
    return name if re.fullmatch(r"[A-Za-z0-9-]{1,39}", name) else ""


status = {"lastRun": datetime.date.today().isoformat(), "holidays": version, "with": packages(), "site": site,
          "pages": sum(1 for _ in open("build/data/urls.txt")), "indexed": indexed, "sponsors": sponsors()}
with open("status.json", "w") as out:
    out.write(json.dumps(status, indent=2) + "\n")

NEW, KEPT = "build/data/slugs.json", "data/slugs.json"
RESERVED = {"about", "api", "assets", "ics"}  # the same rules as okSlug in src/slugs.mjs
GROUPS = {"countries": r"[a-z-]{2,5}", "regions": r"[A-Z]{2}"}  # the names src/build.mjs keeps


def plain(place):
    return (isinstance(place, str) and 0 < len(place) <= 40 and not place.startswith("__")
            and not any(unicodedata.category(ch) in ("Cc", "Cs") for ch in place))


def well_formed(slugs):
    if not isinstance(slugs, dict) or set(slugs) != set(GROUPS):
        return False
    if sum(len(places) for places in slugs["regions"].values()) > 1200:  # 457 today
        return False  # every recorded region costs pages for good, so invented ones must stay few
    for group, names in slugs.items():
        if not isinstance(names, dict):
            return False
        for name, places in names.items():
            if not re.fullmatch(GROUPS[group], name) or not isinstance(places, dict):
                return False
            for place, slug in places.items():
                if not (plain(place) and isinstance(slug, str) and len(slug) < 80
                        and re.fullmatch(r"[a-z0-9]+(-[a-z0-9]+)*", slug)
                        and slug not in RESERVED and not re.fullmatch(r"[0-9]{4}", slug)):
                    return False
            if len(set(places.values())) != len(places):
                return False
    return True


def keeps(new, old):
    return all(new[group].get(name, {}).get(place) == slug
               for group in GROUPS
               for name, places in (old.get(group) or {}).items()
               for place, slug in places.items())


if not os.path.isfile(NEW) or os.path.islink(NEW) or os.path.getsize(NEW) >= 2_000_000:
    print("::warning::The page addresses from this build are missing or too many to be recorded.")
else:
    try:
        new = json.loads(open(NEW, encoding="utf-8").read())
        old = json.load(open(KEPT, encoding="utf-8")) if os.path.isfile(KEPT) else {}
        if well_formed(new) and keeps(new, old if isinstance(old, dict) else {}):
            # Written out afresh: what is stored is always text that every JSON reader accepts.
            text = (json.dumps(new, ensure_ascii=False, indent=1) + "\n").encode("utf-8")
            os.makedirs("data", exist_ok=True)
            with open(KEPT + ".new", "wb") as out:
                out.write(text)
            os.replace(KEPT + ".new", KEPT)
        else:
            print("::warning::The page addresses from this build were not accepted.")
    except (OSError, ValueError, TypeError, AttributeError) as err:
        print(f"::warning::The page addresses from this build could not be read: {err}")

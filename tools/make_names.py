#!/usr/bin/env python3
"""Dev tool: snapshot country and subdivision names into data/names.json.

Needs `pip install holidays babel pycountry`. The site build only reads the
snapshot, so these two extra packages are never needed in the scheduled build.
"""
import json
import pathlib

import holidays
import pycountry
from babel import Locale

ROOT = pathlib.Path(__file__).resolve().parent.parent
LANGS = json.loads((ROOT / "site.config.json").read_text())["languages"]
SHORT = {  # CLDR's long forms ("Hong Kong SAR China") read badly in headings
    "HK": dict(en="Hong Kong", de="Hongkong", fr="Hong Kong", nl="Hongkong", es="Hong Kong",
               it="Hong Kong", pt="Hong Kong", pl="Hongkong", sv="Hongkong"),
    "MO": dict(en="Macao", de="Macau", fr="Macao", nl="Macau", es="Macao",
               it="Macao", pt="Macau", pl="Makau", sv="Macao"),
}

supported = holidays.list_supported_countries(include_aliases=False)
locales = {lang: Locale(lang) for lang in LANGS}
countries, subdivisions = {}, {}
for cc, subs in sorted(supported.items()):
    countries[cc] = {lang: SHORT.get(cc, {}).get(lang) or loc.territories.get(cc, cc)
                     for lang, loc in locales.items()}
    if not subs:
        continue
    by_code = {}
    for alias, code in getattr(holidays.country_holidays(cc), "subdivisions_aliases", {}).items():
        by_code.setdefault(code, alias)
    names = {}
    for sd in subs:
        iso = pycountry.subdivisions.get(code=f"{cc}-{sd}")
        names[sd] = by_code.get(sd) or (iso.name if iso else sd)
    subdivisions[cc] = names

out = ROOT / "data" / "names.json"
out.write_text(json.dumps({"countries": countries, "subdivisions": subdivisions},
                          ensure_ascii=False, indent=1, sort_keys=True) + "\n")
print(f"{len(countries)} countries, {sum(map(len, subdivisions.values()))} subdivisions -> {out}")

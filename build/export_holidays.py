#!/usr/bin/env python3
"""Export public holidays from the python-holidays package, one JSON file per country.

The only third-party dependency of the whole build. It is installed unpinned, so law
changes reach the site with no human in the loop; validate() guards against a broken
or incompatible release (the workflow then falls back to the last known-good version).
"""
import datetime
import json
import pathlib
import sys

import holidays

ROOT = pathlib.Path(__file__).resolve().parent.parent
OUT = ROOT / "build" / "data"
CFG = json.loads((ROOT / "site.config.json").read_text())
SITE_LANGS = sorted({lang.split("-")[0] for lang in CFG["languages"]})
TENTATIVE, OBSERVED = 1, 2
# Categories that are no days off (school terms, working Saturdays) or no holidays at all.
NOT_A_DAY_OFF = {"public", "school", "unofficial", "workday"}
# (country, month, day): national days that are in the data every year, whatever the weekday.
# If several vanish at once, the data is broken.
CANARIES = [("US", 7, 4), ("FR", 7, 14), ("DE", 10, 3), ("BE", 7, 21), ("JP", 1, 1),
            ("BR", 9, 7), ("IT", 8, 15), ("MX", 9, 16), ("PL", 11, 11), ("SE", 6, 6)]


def page_years(today=None):
    """Years that get pages: from firstYear (capped at maxYears) to this year + yearsAhead."""
    cur = (today or datetime.date.today()).year
    last = cur + CFG["yearsAhead"]
    first = max(CFG["firstYear"], last - CFG["maxYears"] + 1)
    return list(range(first, last + 1))


def pick_language(site_lang, supported, default):
    """python-holidays language code that serves a site language, or None."""
    cands = [l for l in supported if l == site_lang or l.split("_")[0] == site_lang]
    if not cands:
        return None
    if default in cands:
        return default
    if site_lang == "en" and "en_US" in cands:
        return "en_US"
    return sorted(cands, key=lambda l: (l != site_lang, l))[0]


def weekend_of(run, year):
    """Weekday numbers (Monday = 0) that are the weekend there in the middle of a year."""
    week = [datetime.date(year, 7, 1) + datetime.timedelta(days=i) for i in range(7)]
    try:
        return sorted(d.weekday() for d in week if run.is_weekend(d))
    except Exception:  # an older release without is_weekend()
        return sorted(getattr(run, "weekend", {5, 6}))


def export_region(cc, subdiv, years, langs):
    """One country or subdivision:
    rows      {year: [[iso, flags, {lang: name}], ...]}
    weekend   {year: [weekday, ...]}
    workdays  [iso, ...]  weekend days that are worked, to make up for a day off
    lieu      {year: n}   rows that are no holiday of their own: days in lieu and swapped days
    """
    runs = {"_": holidays.country_holidays(cc, subdiv=subdiv, years=years)}
    for site_lang, code in langs.items():
        runs[site_lang] = holidays.country_holidays(cc, subdiv=subdiv, years=years, language=code)
    try:  # the same list without days in lieu and without holidays moved to another day
        plain = set(holidays.country_holidays(cc, subdiv=subdiv, years=years, observed=False).keys())
    except Exception:
        plain = None
    marker = runs.get("en", runs["_"])
    out = {str(y): [] for y in years}
    added = dict.fromkeys(years, 0)
    for day in sorted(runs["_"].keys()):
        if day.year not in years:
            continue
        label = marker.get(day, "").lower()
        swapped = "substituted from" in label  # a day off that is worked back on a weekend day
        moved = day not in plain if plain is not None else "observed" in label
        flags = (TENTATIVE if "estimated" in label else 0) | (OBSERVED if moved or swapped else 0)
        if moved or swapped:
            added[day.year] += 1
        names = {"_": runs["_"][day]}
        for site_lang in langs:
            name = runs[site_lang].get(day)
            if name and name != names["_"]:
                names[site_lang] = name
        out[str(day.year)].append([day.isoformat(), flags, names])
    # A holiday that is moved (rather than given a day in lieu) leaves its own date: one row
    # replaces another, so it is no extra row.
    for day in plain or ():
        if day.year in years and day not in runs["_"]:
            added[day.year] -= 1
    workdays = sorted(d.isoformat() for d in getattr(runs["_"], "weekend_workdays", ()) if d.year in years)
    return {
        "rows": out,
        "weekend": {str(y): weekend_of(runs["_"], y) for y in years},
        "workdays": workdays,
        "lieu": {str(y): n for y, n in added.items() if n > 0},
    }


def export_others(cc, subdiv, years, langs, categories, public_dates):
    """Days that are free for some people only (optional, half days, banks, one religion ...):
    {year: [[iso, {lang: name}], ...]}, without the dates that are public holidays anyway."""
    days = {}
    for category in categories:
        try:
            runs = {"_": holidays.country_holidays(cc, subdiv=subdiv, years=years, categories=category)}
            for site_lang, code in langs.items():
                runs[site_lang] = holidays.country_holidays(
                    cc, subdiv=subdiv, years=years, categories=category, language=code)
        except Exception as err:  # a category one subdivision does not have
            print(f"skip {cc}-{subdiv} {category}: {err}", file=sys.stderr)
            continue
        for day, name in runs["_"].items():
            iso = day.isoformat()
            if day.year not in years or iso in public_dates or iso in days:
                continue
            names = {"_": name}
            for site_lang in langs:
                other = runs[site_lang].get(day)
                if other and other != name:
                    names[site_lang] = other
            days[iso] = names
    out = {}
    for iso in sorted(days):
        out.setdefault(iso[:4], []).append([iso, days[iso]])
    return out


def export_country(cc, subdivs, years):
    probe = holidays.country_holidays(cc)
    supported = list(getattr(probe, "supported_languages", ()) or ())
    default = getattr(probe, "default_language", None)
    langs = {}
    for site_lang in SITE_LANGS:
        code = pick_language(site_lang, supported, default)
        if code:
            langs[site_lang] = code
    exported = {"": export_region(cc, None, years, langs)}
    for sd in subdivs:
        try:
            exported[sd] = export_region(cc, sd, years, langs)
        except Exception as err:  # one odd subdivision must not sink the country
            print(f"skip {cc}-{sd}: {err}", file=sys.stderr)
    regions = {sd: region["rows"] for sd, region in exported.items()}
    categories = [c for c in getattr(probe, "supported_categories", ()) if c not in NOT_A_DAY_OFF]
    others = {}
    for sd, region in (regions.items() if categories else ()):
        public_dates = {h[0] for rows in region.values() for h in rows}
        found = export_others(cc, sd or None, years[1:-1], langs, categories, public_dates)
        if found:
            others[sd] = found
    region_names = {}  # several aliases can name one code: keep the first real name, not a code
    for alias, code in getattr(probe, "subdivisions_aliases", {}).items():
        have = region_names.get(code, "")
        if code in regions and (not have or (len(have) <= 3 and len(alias) > len(have))):
            region_names[code] = alias
    weekend = exported[""]["weekend"][str(years[-2])]  # the country's weekend, in the last page year
    weekends = {}  # only where a region or a year differs from that
    for sd, region in exported.items():
        differs = {y: w for y, w in region["weekend"].items() if w != weekend}
        if differs:
            weekends[sd] = differs
    return {
        "code": cc,
        "regionNames": region_names,
        "weekend": weekend,
        "weekends": weekends,
        "workdays": {sd: region["workdays"] for sd, region in exported.items() if region["workdays"]},
        "lieu": {sd: region["lieu"] for sd, region in exported.items() if region["lieu"]},
        "defaultLang": (default or "").split("_")[0],
        "nameLangs": sorted(langs),
        "regions": regions,
        "others": others,
    }


def countries_last_run():
    """How many countries the last published run had (status.json), or 0 when that is unknown."""
    try:
        return int(json.loads((ROOT / "status.json").read_text()).get("countries", 0))
    except (OSError, ValueError, TypeError, AttributeError):
        return 0


def validate(exported, years):
    problems = []
    if len(exported) < 200:
        problems.append(f"only {len(exported)} countries exported")
    before = countries_last_run()
    if len(exported) < 0.9 * before:  # a release that breaks many countries must not shrink the site
        problems.append(f"only {len(exported)} of the last run's {before} countries exported")
    missing = []
    for cc, month, day in CANARIES:
        country = exported.get(cc)
        for y in years:
            dates = {h[0] for h in (country or {"regions": {"": {}}})["regions"][""].get(str(y), [])}
            if f"{y}-{month:02d}-{day:02d}" not in dates:
                missing.append(f"{cc} {y}-{month:02d}-{day:02d}")
    if len({m.split()[0] for m in missing}) > 2:  # one country changing its law must not stop the site
        problems.append("national days missing: " + ", ".join(missing))
    empty = [cc for cc, c in exported.items() if not any(c["regions"][""].values())]
    if len(empty) > 10:
        problems.append(f"{len(empty)} countries have no holidays at all")
    # Years the source does not cover yet get no page; a sudden wave of them means broken data.
    gaps = [f"{cc} {y}" for cc, c in exported.items() if cc not in empty
            for y in years if not c["regions"][""].get(str(y))]
    if gaps:
        print(f"no data yet (these get no page): {', '.join(gaps)}", file=sys.stderr)
    if len({g.split()[0] for g in gaps}) > 25:
        problems.append(f"{len(gaps)} country years have no holidays")
    return problems


def main():
    pages = page_years()
    years = [pages[0] - 1] + pages + [pages[-1] + 1]  # neighbours: breaks cross New Year
    supported = holidays.list_supported_countries(include_aliases=False)
    exported = {}
    for cc, subdivs in sorted(supported.items()):
        try:
            exported[cc] = export_country(cc, list(subdivs), years)
        except Exception as err:
            print(f"skip {cc}: {err}", file=sys.stderr)
    problems = validate(exported, pages)
    if problems:
        print("VALIDATION FAILED:\n  " + "\n  ".join(problems), file=sys.stderr)
        return 1
    (OUT / "countries").mkdir(parents=True, exist_ok=True)
    for stale in (OUT / "countries").glob("*.json"):
        stale.unlink()
    for cc, country in exported.items():
        (OUT / "countries" / f"{cc}.json").write_text(
            json.dumps(country, ensure_ascii=False, separators=(",", ":")))
    (OUT / "meta.json").write_text(json.dumps({
        "holidaysVersion": holidays.__version__, "years": pages, "countries": sorted(exported)}))
    print(f"exported {len(exported)} countries, pages for {pages[0]}-{pages[-1]}, holidays {holidays.__version__}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

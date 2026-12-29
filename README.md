# Long Weekend Atlas

Public holidays, long weekends, bridge days and an exact leave planner for almost 250 countries
and their regions, in ten languages, with a free JSON API and calendar feeds. A static site that
rebuilds and republishes itself; nobody has to touch it.

**Site:** https://barutor1.github.io/business/

## How it runs itself

`.github/workflows/site.yml` runs twice a month and after every change to `main`:

1. `build/build.sh` installs the newest [python-holidays](https://github.com/vacanza/holidays)
   release, exports the data, renders about 4,700 pages plus the API and feeds into `dist/`,
   and tests the result. If a new data release is broken, it rebuilds with the last version
   that worked (stored in `status.json`), so the site keeps moving forward on its own.
2. `build/publish.sh` pushes `dist/` to the `gh-pages` branch when something changed, records
   the run in `status.json`, re-enables its own schedule (GitHub pauses schedules in
   repositories that look idle) and reports changed pages to search engines through IndexNow.

The years on the site follow the calendar: every year from 2026 to two years ahead, eight at
most. When a year leaves that range, its addresses lead on to the country page. A year the
holiday data does not cover yet gets its pages as soon as it does.

Two things keep it safe to leave alone. The holiday data is the only outside code, and it runs
as a separate user without credentials, on a copy of the code; the publish step treats what it
produced as plain data. And a page address never changes once it exists: `data/slugs.json`
remembers every address handed out, whatever later data calls the place.

## One-time setup

- **Hosting:** GitHub Pages serves the `gh-pages` branch. On a free GitHub plan the repository
  must be public. Settings → Pages → Deploy from a branch → `gh-pages`.
- **Getting paid:** put a payment or donation link in `site.config.json` (`support.url`), a
  GitHub Sponsors user name (`support.sponsors`), or both. The support box and its menu link
  appear on every page at the next build. They stay hidden while both are empty.
- **Search engines:** changed pages are reported to Bing, Yandex and others on every run. Google
  learns about a site from links or from Search Console: add the site there, put the code it
  gives you in `verification.google` and submit `sitemap.xml`. (At a `github.io/<repository>`
  address `robots.txt` is not read, so nothing else announces the sitemap.)
- **Optional:** `siteUrl` for a custom domain, `contact` for the details that many countries
  require on a site that takes money.

## Working on it

```bash
bash build/build.sh
```

```bash
SITE_URL=http://localhost:8080 node src/build.mjs
```

Needs Python 3.10+ and Node 20+, nothing else. `src/lib` holds the date arithmetic, the
optimizer and the Excel and iCalendar writers; the same files run in the build and in the
browser. Interface texts are in `src/i18n`.

## Licences

Code: MIT. Holiday data: python-holidays (MIT). Country names: Unicode CLDR, through the
runtime's `Intl` data.

# Long Weekend Atlas

Public holidays, long weekends, bridge days and an exact leave planner for almost 250 countries
and their regions, in ten languages, with a free JSON API and calendar feeds. A static site that
rebuilds and republishes itself; nobody has to touch it.

**Site:** https://barutor1.github.io/business/

## How it runs itself

`.github/workflows/site.yml` runs twice a month and after every change to `main`:

1. `build/build.sh` installs the newest [python-holidays](https://github.com/vacanza/holidays)
   release, exports its data, checks that every field is sound and nothing is missing, renders
   about 4,700 pages plus the API and feeds into `dist/`, and tests them. If any of that fails or
   takes too long, it starts again from nothing with the last version that worked (stored in
   `status.json`), so a broken release never stops the site.
2. `build/publish.sh` pushes `dist/` to the `gh-pages` branch when something changed, makes sure
   that the web address shows the new version, reports the changed pages to search engines
   through IndexNow, and records the run in `status.json`.
3. The last step re-enables the schedule (GitHub pauses schedules in repositories that look
   idle). It also runs after a failed build, so the site picks itself up again once whatever
   broke is fixed.

The years on the site follow the calendar: every year from 2026 to two years ahead, eight at
most, and fewer if the site would otherwise outgrow free hosting (`maxSiteMB`). A year the
holiday data does not cover yet gets its pages as soon as it does.

Two things keep it safe to leave alone:

- **The holiday data is the only outside code.** It runs as a separate user without credentials,
  on a copy of the code, in a closed-off view of the machine, for ten minutes at most. Nothing
  but its data is taken from there: JSON that is checked field by field before this repository's
  own code renders the pages from it.
- **An address that exists once goes on working.** `data/slugs.json` remembers every page address
  handed out, whatever later data calls the place. A year or region that no longer has a page
  leads on to its country, and a region with a new code to its new address.

## One-time setup

- **Hosting:** GitHub Pages serves the `gh-pages` branch. On a free GitHub plan the repository
  must be public. Settings → Pages → Deploy from a branch → `gh-pages`.
- **Getting paid:** sign up for [GitHub Sponsors](https://github.com/sponsors) with the account named
  in `site.config.json` (`support.sponsors`). Every run checks whether that Sponsors page is open to
  the public; the support box and its menu link appear on every page with the first run after GitHub
  has approved it, and go away if the page is ever closed. Sponsors need a GitHub account; a donation
  or crowdfunding link for everybody else goes in `support.url` and shows at the next build. (GitHub
  Pages allows such links; it does not allow using a site mainly as a shop.)
- **Search engines:** changed pages are reported to Bing, Yandex and others on every run. Google
  learns about a site from links or from Search Console: add the site there, put the code or the
  tag it gives you in `verification.google` and submit `sitemap.xml`. (At a `github.io/<repository>`
  address `robots.txt` is not read, so nothing else announces the sitemap.)
- **Optional:** `siteUrl` for a domain of your own (set it in GitHub's Pages settings as well),
  `contact` for the details that many countries require on a site that takes money.

## Working on it

```bash
bash build/build.sh
```

```bash
SITE_URL=http://localhost:8080 node src/build.mjs
```

The first command fetches the data, renders and tests; the second only renders again, for a
local address. Needs Python 3.11+ and Node 20+, nothing else. `src/lib` holds the date arithmetic, the
optimizer and the Excel and iCalendar writers; the same files run in the build and in the
browser. Interface texts are in `src/i18n`.

## Licences

Code: MIT. Holiday data: python-holidays (MIT). Country names: Unicode CLDR, through the
runtime's `Intl` data.

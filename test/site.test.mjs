// Checks the built site in dist/ (run `node src/build.mjs` first). Structural rules only:
// nothing here depends on a particular country's law, so a legal change can never block a build.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toDay, dow } from '../src/lib/dates.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIST = path.join(ROOT, 'dist');
const files = new Set();
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p); else files.add(path.relative(DIST, p).split(path.sep).join('/'));
  }
})(DIST);
const read = (f) => fs.readFileSync(path.join(DIST, f), 'utf8');
const SITE = fs.readFileSync(path.join(ROOT, 'build/data/site.txt'), 'utf8').trim();
const BASE = new URL(`${SITE}/`).pathname;
const html = [...files].filter((f) => f.endsWith('.html'));
const report = (problems) => assert.equal(problems.length, 0, `${problems.length} problems, e.g.\n${problems.slice(0, 12).join('\n')}`);
const attr = (tag, name) => new RegExp(`${name}="([^"]*)"`).exec(tag)?.[1];

const meta = new Map(); // file -> { canonical, alternates }
test('pages are complete and every internal link resolves', () => {
  const problems = [], boxes = new Set();
  assert.ok(html.length > 1000, `only ${html.length} pages`);
  for (const need of ['index.html', '404.html', 'sitemap.xml', 'robots.txt', '.nojekyll', 'assets/app.js', 'assets/style.css', 'api/v1/index.json']) {
    if (!files.has(need)) problems.push(`missing ${need}`);
  }
  for (const f of html) {
    const src = read(f), bad = (msg) => problems.push(`${f}: ${msg}`);
    const forward = /<meta http-equiv="refresh" content="0;url=([^"]+)">/.exec(src)?.[1]; // the address of a year that is no longer kept
    if (forward) {
      if (!files.has(`${forward.slice(BASE.length)}index.html`)) bad(`leads to a missing page: ${forward}`);
      continue;
    }
    if ((src.match(/<h1[ >]/g) || []).length !== 1) bad('needs exactly one h1');
    if (!/<title>[^<]{10,}<\/title>/.test(src)) bad('title missing or too short');
    if (!/<meta name="description" content="[^"]{20,}">/.test(src)) bad('description missing or too short');
    if (!/^<!doctype html><html lang="[a-zA-Z-]+">/.test(src)) bad('doctype or lang missing');
    const visible = src.replace(/<script[\s\S]*?<\/script>/g, '').replace(/<(code|pre)>[\s\S]*?<\/\1>/g, '').replace(/ data-(in|today|tomorrow)="[^"]*"/g, '');
    const leftover = /\{[a-z0-9_]+\}|undefined|\bNaN\b|\[object /.exec(visible);
    if (leftover) bad(`unresolved text "${leftover[0]}"`);
    for (const [, url] of src.matchAll(/ (?:href|src)="([^"]+)"/g)) {
      if (/^(https?:|webcal:|mailto:|#|\?)/.test(url)) continue;
      if (!url.startsWith(BASE)) { bad(`link outside the site base: ${url}`); continue; }
      const rel = url.slice(BASE.length).split('#')[0].split('?')[0];
      const target = rel === '' ? 'index.html' : rel.endsWith('/') ? `${rel}index.html` : rel;
      if (!files.has(target)) bad(`broken link ${url}`);
    }
    const box = src.includes(' id="support"');
    boxes.add(box);
    if (box !== src.includes('href="#support"')) bad('the support box and its menu link do not go together');
    const canonical = /<link rel="canonical" href="([^"]+)">/.exec(src)?.[1];
    const alternates = [...src.matchAll(/<link rel="alternate" hreflang="([^"]+)" href="([^"]+)">/g)].map((m) => [m[1], m[2]]);
    if (f.endsWith('/index.html')) {
      if (canonical !== `${SITE}/${f.slice(0, -'index.html'.length)}`) bad(`canonical is ${canonical}`);
      meta.set(canonical, alternates);
    }
  }
  if (boxes.size > 1) problems.push('the support box is on some pages only');
  report(problems);
});

test('language alternates point at each other', () => {
  const problems = [];
  for (const [canonical, alternates] of meta) {
    const tags = alternates.map((a) => a[0]);
    if (new Set(tags).size !== tags.length) problems.push(`${canonical}: duplicate hreflang`);
    for (const [tag, url] of alternates) {
      if (tag === 'x-default') continue;
      const back = meta.get(url);
      if (!back) problems.push(`${canonical}: alternate ${url} does not exist`);
      else if (!back.some((b) => b[1] === canonical)) problems.push(`${canonical}: ${url} does not link back`);
    }
  }
  report(problems);
});

test('the sitemap lists every page exactly once', () => {
  const listed = [...files].filter((f) => /^sitemap-\d+\.xml$/.test(f)).flatMap((f) => [...read(f).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]));
  assert.equal(new Set(listed).size, listed.length, 'duplicate sitemap entries');
  assert.deepEqual([...listed].sort(), [...meta.keys()].sort());
});

test('the API files are consistent with themselves', () => {
  const problems = [], index = JSON.parse(read('api/v1/index.json'));
  assert.ok(index.countries.length >= 200);
  for (const c of index.countries) {
    for (const id of [c.id, ...c.subdivisions.map((s) => s.id)]) {
      if (!/^[A-Za-z0-9-]+$/.test(id)) problems.push(`unsafe id ${id}`);
      if (!files.has(`ics/${id}.ics`)) problems.push(`missing feed for ${id}`);
      const years = c.subdivisions.find((s) => s.id === id)?.years || c.years;
      if (id === c.id && !years.length) problems.push(`${id}: listed without a year`);
      if (years.some((y) => !index.years.includes(y))) problems.push(`${id}: year outside the range`);
      for (const year of years) {
        const file = `api/v1/${id}/${year}.json`, bad = (msg) => problems.push(`${file}: ${msg}`);
        if (!files.has(file)) { bad('missing'); continue; }
        const d = JSON.parse(read(file)), weekend = new Set(d.weekend), dates = d.holidays.map((h) => h.date), worked = new Set(d.working_weekend_days);
        if (!dates.length) bad('a year without holidays must not be published');
        if (dates.some((x) => !x.startsWith(`${year}-`))) bad('holiday outside the year');
        if (dates.join() !== [...new Set(dates)].sort().join()) bad('holidays not sorted and unique');
        if (!(d.holiday_count > 0 && d.holiday_count <= dates.length)) bad('holiday count out of range');
        if (d.working_weekend_days.some((x) => !weekend.has(dow(toDay(x)) + 1) || !x.startsWith(`${year}-`))) bad('a worked weekend day is no weekend day of the year');
        const isWeekend = (iso) => weekend.has(dow(toDay(iso)) + 1) && !worked.has(iso), holiday = new Set(dates);
        for (const lw of d.long_weekends) {
          let made = false;
          for (let n = toDay(lw.from); n <= toDay(lw.to); n++) {
            const iso = new Date(n * 86400000).toISOString().slice(0, 10);
            if (worked.has(iso) && !holiday.has(iso)) bad(`long weekend ${lw.from} runs through a worked weekend day`);
            if (holiday.has(iso) && !isWeekend(iso)) made = true;
          }
          if (!made) bad(`long weekend ${lw.from} has no holiday of ${year} on a working day`);
        }
        const days = toDay(`${year}-12-31`) - toDay(`${year}-01-01`) + 1;
        let working = 0;
        for (let n = toDay(`${year}-01-01`); n < toDay(`${year}-01-01`) + days; n++) {
          const iso = new Date(n * 86400000).toISOString().slice(0, 10);
          if (!isWeekend(iso) && !holiday.has(iso)) working++;
        }
        if (working !== d.working_days.total || d.working_days.months.reduce((a, b) => a + b, 0) !== working) bad('working days do not add up');
        for (const [budget, plan] of Object.entries(d.leave_plans)) {
          const leave = plan.breaks.flatMap((b) => b.leave_days);
          if (leave.length !== plan.leave_used || leave.length > +budget) bad(`plan ${budget} uses the wrong number of leave days`);
          if (leave.some((x) => isWeekend(x) || holiday.has(x) || !x.startsWith(`${year}-`))) bad(`plan ${budget} takes leave on a day off`);
          if (plan.breaks.reduce((a, b) => a + b.days_off, 0) !== plan.days_off) bad(`plan ${budget} total is wrong`);
          for (let i = 1; i < plan.breaks.length; i++) if (toDay(plan.breaks[i].from) - toDay(plan.breaks[i - 1].to) < 2) bad(`plan ${budget} breaks touch`);
        }
        for (const b of d.bridge_days) if (b.days_off < 2 * b.leave_days.length) bad('bridge below two days off per leave day');
      }
    }
  }
  report(problems);
});

test('calendar feeds are valid iCalendar', () => {
  const problems = [];
  const feeds = [...files].filter((x) => x.endsWith('.ics'));
  for (const page of html) { // every feed a page offers exists
    for (const [, url] of read(page).matchAll(/href="webcal:\/\/[^"/]+([^"]+)"/g)) {
      if (!files.has(url.slice(BASE.length))) problems.push(`${page}: feed ${url} is missing`);
    }
  }
  for (const f of feeds) {
    const text = read(f), lines = text.split('\r\n');
    if (lines[0] !== 'BEGIN:VCALENDAR' || lines.at(-2) !== 'END:VCALENDAR' || lines.at(-1) !== '') problems.push(`${f}: bad envelope`);
    if (lines.some((l) => Buffer.byteLength(l) > 75)) problems.push(`${f}: line longer than 75 octets`);
    if ((text.match(/BEGIN:VEVENT/g) || []).length !== (text.match(/END:VEVENT/g) || []).length) problems.push(`${f}: unbalanced events`);
  }
  report(problems);
});

test('browser modules only import files that are shipped', () => {
  for (const f of [...files].filter((x) => x.startsWith('assets/') && x.endsWith('.js'))) {
    for (const [, spec] of read(f).matchAll(/(?:from|import\()\s*'(\.[^']+)'/g)) {
      assert.ok(files.has(path.posix.join(path.posix.dirname(f), spec)), `${f} imports ${spec}`);
    }
  }
});

const recorded = () => { try { return JSON.parse(fs.readFileSync(new URL('../data/slugs.json', import.meta.url), 'utf8')); } catch { return {}; } };
test('no page address that was handed out before has changed', () => {
  const frozen = recorded();
  const kept = JSON.parse(fs.readFileSync(new URL('../build/data/slugs.json', import.meta.url), 'utf8'));
  const moved = [];
  for (const group of ['countries', 'regions']) {
    for (const [name, places] of Object.entries(frozen[group] || {})) {
      for (const [place, slug] of Object.entries(places)) {
        if (kept[group]?.[name]?.[place] !== slug) moved.push(`${group}/${name}/${place}`);
      }
    }
  }
  assert.deepEqual(moved, []);
});

test('every address that was handed out before still leads somewhere', () => {
  const { countries = {}, regions = {} } = recorded(), { years } = JSON.parse(read('api/v1/index.json')), dead = [];
  for (const [lang, places] of Object.entries(countries)) {
    if (!files.has(`${lang}/index.html`)) continue; // a language that was switched off
    for (const [cc, slug] of Object.entries(places)) {
      const at = [`${lang}/${slug}`, ...years.flatMap((y) => ['', ...(lang === 'en' ? Object.values(regions[cc] || {}) : [])].map((r) => `${lang}/${slug}/${r && `${r}/`}${y}`))];
      dead.push(...at.filter((a) => !files.has(`${a}/index.html`)));
    }
  }
  report(dead);
});

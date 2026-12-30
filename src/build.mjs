#!/usr/bin/env node
// Renders the whole static site into dist/ from the exported holiday data.
// No dependencies: `node src/build.mjs` (after `python3 build/export_holidays.py`).
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toDay, dow, daysInMonth } from './lib/dates.mjs';
import { makeCalendar, optimize, longWeekends, bridges, workingDays } from './lib/optimizer.mjs';
import { buildIcs } from './lib/ics.mjs';
import { esc, fmtLong, fmtWeekday, fmtRange, monthName, weekdayNames, breakRows, breaksHead } from './lib/view.mjs';
import { slugify, RESERVED, assign } from './slugs.mjs';
import { checkData, checkCoverage } from './check.mjs';
import { webAddress, siteAddress, githubName, verificationCode } from './config.mjs';
import { sponsorsPageOpen } from './sponsors.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const json = (p) => JSON.parse(read(p));
const cfg = json('site.config.json'), meta = json('build/data/meta.json');
// The holiday data comes from outside code: nothing is rendered from it before it is checked. Its
// form is right, its years are the ones due today, and nothing is missing.
const DATA = checkData(meta, (cc) => json(`build/data/countries/${cc}.json`));
const LAST_YEAR = new Date().getFullYear() + cfg.yearsAhead, FIRST_YEAR = Math.max(cfg.firstYear, LAST_YEAR - cfg.maxYears + 1);
if (meta.years[0] !== FIRST_YEAR || meta.years.at(-1) !== LAST_YEAR) throw new Error(`holiday data: made for ${meta.years[0]}-${meta.years.at(-1)}, not for ${FIRST_YEAR}-${LAST_YEAR}`);
checkCoverage(meta.years, DATA);

// Where the site lives: a custom URL from the config, or the repository's GitHub Pages address.
const [owner = '', repoName = ''] = (process.env.GITHUB_REPOSITORY || '').split('/');
const pagesUrl = owner && `https://${owner.toLowerCase()}.github.io${repoName.toLowerCase() === `${owner.toLowerCase()}.github.io` ? '' : `/${repoName}`}`;
const ownSite = siteAddress(cfg.siteUrl);
if (cfg.siteUrl && !ownSite) console.log('::warning::"siteUrl" in site.config.json is not a web address, so it is ignored.');
const SITE = ownSite || siteAddress(process.env.SITE_URL || pagesUrl || 'http://localhost:8080');
const BASE = new URL(`${SITE}/`).pathname;
const SOURCE = webAddress(cfg.sourceUrl) || (owner ? `https://github.com/${owner}/${repoName}` : '');
const OUT = path.join(ROOT, 'dist');

// The page years: those the data was exported for. If the site would outgrow its size budget,
// the oldest of them are left out, as many as it takes (see the end of this file).
const KEEP = Math.min(meta.years.length, cfg.yearsAhead + 1); // this year and the years ahead always stay
const DROP = Math.min(Math.max(0, Math.trunc(Number(process.env.DROP_YEARS) || 0)), meta.years.length - KEEP);
const YEARS = meta.years.slice(DROP), Y1 = YEARS[0], Y2 = YEARS.at(-1);
const THIS_YEAR = Math.min(Math.max(new Date().getUTCFullYear(), Y1), Y2);
const BUDGETS = [5, 10, 15, 20, 25], HEADLINE = 10, MIN_LENGTHS = [3, 4, 5, 7, 9];

// --- languages and which countries each one covers -------------------------------------------
const LANGS = {
  en: { locale: 'en-GB', tag: 'en', label: 'English' },
  de: { locale: 'de-DE', tag: 'de', label: 'Deutsch' },
  fr: { locale: 'fr-FR', tag: 'fr', label: 'Français' },
  nl: { locale: 'nl-NL', tag: 'nl', label: 'Nederlands' },
  es: { locale: 'es-ES', tag: 'es', label: 'Español' },
  it: { locale: 'it-IT', tag: 'it', label: 'Italiano' },
  pt: { locale: 'pt-PT', tag: 'pt-PT', label: 'Português (Portugal)' },
  'pt-br': { locale: 'pt-BR', tag: 'pt-BR', label: 'Português (Brasil)' },
  pl: { locale: 'pl-PL', tag: 'pl', label: 'Polski' },
  sv: { locale: 'sv-SE', tag: 'sv', label: 'Svenska' },
};
const LANG_LIST = cfg.languages.filter((l) => LANGS[l]);
// English covers every country. The other languages cover the countries where they are spoken
// (with regions) plus a common set of large and neighbouring countries.
const NATIVE = {
  de: ['DE', 'AT', 'CH', 'LI', 'LU', 'BE'],
  fr: ['FR', 'BE', 'CH', 'LU', 'CA', 'MC', 'SN', 'CI', 'MA', 'TN', 'DZ', 'CM', 'MG', 'HT', 'BF', 'ML', 'NE', 'TG', 'BJ', 'GA', 'CD', 'CG'],
  nl: ['NL', 'BE', 'SR', 'AW', 'CW'],
  es: ['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN', 'PY', 'SV', 'NI', 'CR', 'PA', 'UY', 'PR'],
  it: ['IT', 'CH', 'SM', 'VA'],
  pt: ['PT', 'AO', 'MZ', 'CV', 'ST', 'GW', 'TL'],
  'pt-br': ['BR'],
  pl: ['PL'],
  sv: ['SE', 'FI', 'AX'],
};
const COMMON = ['US', 'GB', 'DE', 'FR', 'ES', 'IT', 'NL', 'BE', 'CH', 'AT', 'PT', 'PL', 'SE', 'NO', 'DK', 'FI', 'IE', 'LU', 'CA', 'AU',
  'JP', 'CN', 'IN', 'BR', 'MX', 'TR', 'GR', 'CZ', 'HR', 'HU'];
const POPULAR_EN = ['US', 'GB', 'CA', 'AU', 'IE', 'NZ', 'IN', 'ZA', 'SG', 'DE', 'FR', 'ES', 'IT', 'NL', 'JP', 'BR'];
const FERIADOS = new Set(['AR', 'CL', 'PE', 'VE', 'EC', 'GT', 'CU', 'BO', 'DO', 'HN', 'PY', 'SV', 'NI', 'CR', 'PA', 'UY', 'PR']); // "feriados", not "festivos"
const MONTH_FIRST = new Set(['US', 'CA', 'PH', 'PR', 'GU', 'VI', 'AS', 'MP', 'UM', 'FM', 'MH', 'PW']); // English dates as "May 6"
const SHORT_NAME = new Set(['HK', 'MO', 'PS']); // CLDR's long forms ("Hong Kong SAR China") read badly

const STRINGS = Object.fromEntries(LANG_LIST.map((l) => [l, json(`src/i18n/${l}.json`)]));
const variant = (lang, cc) => (lang === 'es' && FERIADOS.has(cc) ? 'feriados' : lang === 'de' && cc === 'AT' ? 'at' : ''); // regional wording
const fill = (s, vars = {}) => s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
const tr = (lang, key, vars, cc) => {
  const v = variant(lang, cc);
  return fill((v && STRINGS[lang][`${key}@${v}`]) || STRINGS[lang][key] || STRINGS.en[key] || key, vars);
};
const cap = (s, locale) => s.charAt(0).toLocaleUpperCase(locale) + s.slice(1);

// --- data --------------------------------------------------------------------------------------
/** The page years the source has holidays for. A year it does not cover yet gets no page, and
 *  a country without any holiday (uninhabited islands, holidays suspended) is left out. */
const yearsOf = (cc, sd) => YEARS.filter((y) => (DATA[cc].regions[sd]?.[y] || []).length > 0);
const nearestYear = (cc, sd, y) => { const ys = yearsOf(cc, sd); return ys.includes(y) ? y : ys.filter((x) => x < y).at(-1) ?? ys[0]; };
/** Weekend weekdays (Monday = 0): a few regions rest on other days than their country. */
const weekendOf = (cc, sd, year) => DATA[cc].weekends?.[sd]?.[year] || DATA[cc].weekend;
const display = new Map();
const cname = (lang, cc) => {
  const key = `${lang}|${cc}`;
  if (!display.has(key)) {
    let name = cc;
    try { name = new Intl.DisplayNames([LANGS[lang].locale], { type: 'region', style: SHORT_NAME.has(cc) ? 'short' : 'long' }).of(cc) || cc; } catch { /* unknown code */ }
    display.set(key, name);
  }
  return display.get(key);
};
/** Codes that stand for no country get no pages: those without a name, and the few that have one ("Pseudo-Accents"). */
const NO_COUNTRY = /^(AA|EU|EZ|Q[M-Z]|UN|X[A-JL-Z]|ZZ)$/; // XK is Kosovo
const ALL = meta.countries.filter((cc) => yearsOf(cc, '').length && !NO_COUNTRY.test(cc) && cname('en', cc) !== cc);
const LIVE = new Set(ALL);
const sname = (cc, sd) => DATA[cc].regionNames?.[sd] || sd;
/** Days that are free for some people only: [[iso, names], ...]. Never used in the figures. */
const others = (cc, sd, year) => DATA[cc].others?.[sd]?.[year] || [];
const subdivs = (cc) => Object.keys(DATA[cc].regions).filter(Boolean);
const sameDates = (a = [], b = []) => a.length === b.length && a.every((h, i) => h[0] === b[i][0]);
/** Regions whose holidays or weekend differ from the national ones get their own pages. */
const OWN = Object.fromEntries(ALL.map((cc) => [cc, subdivs(cc).filter((sd) => yearsOf(cc, sd).length &&
  YEARS.some((y) => DATA[cc].weekends?.[sd]?.[y] || !sameDates(DATA[cc].regions[sd][y], DATA[cc].regions[''][y])))]));

const COUNTRIES = Object.fromEntries(LANG_LIST.map((l) => [l,
  l === 'en' ? ALL : [...new Set([...(NATIVE[l] || []), ...COMMON])].filter((cc) => LIVE.has(cc))]));
const COUNTRY_SET = Object.fromEntries(LANG_LIST.map((l) => [l, new Set(COUNTRIES[l])]));
const showsRegions = (lang, cc) => lang === 'en' || (NATIVE[lang] || []).includes(cc);
const hasRegions = (lang, cc) => OWN[cc].length > 0 && showsRegions(lang, cc);
const hasPage = (lang, cc, sd) => COUNTRY_SET[lang].has(cc) && (!sd || (hasRegions(lang, cc) && OWN[cc].includes(sd)));
const localeFor = (lang, cc) => (lang === 'en' ? (MONTH_FIRST.has(cc) ? 'en-US' : 'en-GB') : LANGS[lang].locale);

// --- URLs --------------------------------------------------------------------------------------
// A page address never changes once it exists. Names come from the runtime's language data and
// from the holiday data, and both get revised, so data/slugs.json keeps every address handed out
// so far and only a place that is new gets a fresh one (see slugs.mjs).
const FROZEN = fs.existsSync(path.join(ROOT, 'data/slugs.json')) ? json('data/slugs.json') : {};
const KEPT = { countries: {}, regions: {} }; // the frozen addresses plus the new ones
const SLUG = {}, RSLUG = {}, SAFE = {};
for (const lang of LANG_LIST) {
  SLUG[lang] = KEPT.countries[lang] = assign(FROZEN.countries?.[lang], COUNTRIES[lang], (cc, used) => {
    const s = slugify(cname(lang, cc), lang) || cc.toLowerCase();
    return RESERVED.has(s) || used.has(s) ? `${s}-${cc.toLowerCase()}` : s;
  });
}
for (const cc of ALL) { // region addresses (shared by all languages) and file-safe ids for the API and feeds
  RSLUG[cc] = assign(FROZEN.regions?.[cc], OWN[cc], (sd, used) => {
    let s = slugify(sname(cc, sd)) || slugify(sd) || 'region';
    if (/^\d{4}$/.test(s)) s = `r-${s}`;
    return used.has(s) ? `${s}-${slugify(sd) || used.size}` : s;
  });
  if (Object.keys(RSLUG[cc]).length) KEPT.regions[cc] = RSLUG[cc];
  const ids = new Set();
  SAFE[cc] = { '': cc };
  for (const sd of [...subdivs(cc), ...Object.keys(RSLUG[cc]).filter((code) => !DATA[cc].regions[code])]) { // the codes of today first
    const base = `${cc}-${sd.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'x'}`;
    let id = base;
    for (let n = 2; ids.has(id.toLowerCase()); n++) id = `${base}-${n}`;
    ids.add(id.toLowerCase()); SAFE[cc][sd] = id;
  }
}
for (const [lang, map] of Object.entries(FROZEN.countries || {})) { // languages switched off keep their addresses too
  if (!KEPT.countries[lang] && /^[a-z-]{2,5}$/.test(lang)) KEPT.countries[lang] = assign(map, [], () => '');
}
for (const [cc, map] of Object.entries(FROZEN.regions || {})) {
  if (!KEPT.regions[cc] && /^[A-Z]{2}$/.test(cc)) KEPT.regions[cc] = assign(map, [], () => '');
}
/** The region that took over the name of another one: the same place under a new code. */
const heirOf = (cc, sd) => OWN[cc].find((other) => other !== sd && slugify(sname(cc, other)) === RSLUG[cc][sd]);
const sorted = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k] && typeof o[k] === 'object' ? sorted(o[k]) : o[k]]));
fs.writeFileSync(path.join(ROOT, 'build/data/slugs.json'), `${JSON.stringify(sorted(KEPT), null, 1)}\n`);
const href = (rel) => BASE + rel, abs = (rel) => `${SITE}/${rel}`;
const pHome = (lang) => `${lang}/`;
const pHub = (lang, cc) => `${lang}/${SLUG[lang][cc]}/`;
const pYear = (lang, cc, sd, year) => `${lang}/${SLUG[lang][cc]}/${sd ? `${RSLUG[cc][sd]}/` : ''}${year}/`;

// --- computed facts per region and year ----------------------------------------------------------
const factCache = new Map();
function facts(cc, sd, year) {
  const key = `${cc}|${sd}|${year}`;
  if (factCache.has(key)) return factCache.get(key);
  const c = DATA[cc], reg = c.regions[sd], rows = reg[year] || [], weekend = weekendOf(cc, sd, year);
  const worked = (c.workdays?.[sd] || []).filter((d) => weekend.includes(dow(toDay(d)))); // any other day is worked anyway
  const around = [...(reg[year - 1] || []), ...rows, ...(reg[year + 1] || [])].map((h) => h[0]);
  const cal = makeCalendar(year, weekend, around, worked);
  const inside = (d) => toDay(d) >= cal.start && toDay(d) < cal.start + cal.n;
  const free = rows.filter((h) => cal.gain[toDay(h[0]) - cal.start]).length; // holiday dates that give a working day off
  const f = {
    rows, cal, weekend,
    lw: longWeekends(cal), br: bridges(cal), wd: workingDays(cal),
    plans: Object.fromEntries(BUDGETS.map((b) => [b, optimize(cal, b)])),
    onWeekend: rows.length - free,
    // Days in lieu and swapped days are rows of the table, but no public holidays of their own.
    lieu: Math.min(c.lieu?.[sd]?.[year] || 0, free, Math.max(0, rows.length - 1)),
    nearby: around.filter((d) => +d.slice(0, 4) !== year && inside(d)),
    worked: worked.filter(inside), // weekend days that are worked
  };
  f.count = rows.length - f.lieu;
  f.working = f.wd.reduce((a, m) => a + m.working, 0);
  factCache.set(key, f);
  return f;
}
/**
 * Holiday name for a page language, plus the local name when that is something else.
 * `plang` and `slang` say which language a name is in when it is not the page's.
 */
function hname(cc, h, lang) {
  const n = h[2], base = lang.split('-')[0], c = DATA[cc];
  // The export stores a translation only when it differs from the local name.
  const own = n[base] || (c.defaultLang === base || c.nameLangs.includes(base) ? n._ : '');
  const primary = own || n.en || n._;
  const other = (code) => (code && code !== base ? code : '');
  return { primary, plang: own ? '' : other(n.en ? 'en' : c.defaultLang),
    secondary: n._ !== primary ? n._ : '', slang: other(c.defaultLang) };
}
const nameTag = (tag, text, code, cls = '') => `<${tag}${cls ? ` class="${cls}"` : ''}${code ? ` lang="${esc(code)}"` : ''}>${esc(text)}</${tag}>`;

// --- page shell ----------------------------------------------------------------------------------
const pages = []; // { rel, alts } for the sitemap
// Files are written as they are made, into a folder that takes the place of dist/ at the very end:
// the site is never held in memory, and a build that fails leaves the old dist/ as it was.
const TMP = `${OUT}.tmp`;
fs.rmSync(TMP, { recursive: true, force: true });
const sizes = new Map(), made = new Set(); // rel path -> length
const put = (rel, content) => {
  if (rel.startsWith('/') || rel.split('/').includes('..')) throw new Error(`refusing to write outside the site: ${rel}`);
  const file = path.join(TMP, rel), dir = path.dirname(file);
  if (!made.has(dir)) { fs.mkdirSync(dir, { recursive: true }); made.add(dir); }
  fs.writeFileSync(file, content);
  sizes.set(rel, typeof content === 'string' ? Buffer.byteLength(content) : content.length);
};
const written = (rel) => fs.readFileSync(path.join(TMP, rel));
const jsonScript = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const SUPPORT = { url: webAddress(cfg.support?.url), sponsors: githubName(cfg.support?.sponsors) };
if (SUPPORT.sponsors) { // linked only while the page is open; when that cannot be seen, it stays as it was
  let last;
  try { last = json('status.json')?.sponsors; } catch { /* no usable record */ }
  const before = last === SUPPORT.sponsors, open = await sponsorsPageOpen(SUPPORT.sponsors, before);
  console.log(open === null ? `::warning::Could not see whether the GitHub Sponsors page is open. It stays ${before ? 'linked' : 'unlinked'}.`
    : `The GitHub Sponsors page is ${open ? 'open: every page links to it' : 'not open: it is not linked'}.`);
  if (!(open ?? before)) SUPPORT.sponsors = '';
}
const supported = SUPPORT.url || SUPPORT.sponsors;

function supportBox(t) {
  if (!supported) return '';
  return `<aside class="support" id="support"><h2>${esc(t('support_h'))}</h2><p>${esc(t('support_p'))}</p><p class="buttons">${
    SUPPORT.url ? `<a class="btn primary" href="${esc(SUPPORT.url)}" rel="noopener">${esc(t('support_btn'))}</a>` : ''}${
    SUPPORT.sponsors ? `<a class="btn${SUPPORT.url ? '' : ' primary'}" href="https://github.com/sponsors/${esc(SUPPORT.sponsors)}" rel="noopener">${esc(t('support_gh'))}</a>` : ''}</p></aside>`;
}

function page({ lang, cc, rel, alts, title, desc, body, data, crumbs, index = true }) {
  const t = (k, v) => tr(lang, k, v, cc), L = LANGS[lang];
  alts = alts || [[lang, rel]];
  const xdef = (alts.find(([l]) => l === 'en') || alts[0])[1];
  const altOf = Object.fromEntries(alts), english = lang === 'en' ? '' : ' hreflang="en"'; // About and API exist in English only
  const ld = crumbs && { '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: crumbs.map(([name, to], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(to ? { item: abs(to) } : {}) })) };
  const html = `<!doctype html><html lang="${L.tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">` +
    (index ? `<link rel="canonical" href="${abs(rel)}">` : '<meta name="robots" content="noindex">') +
    (index && alts.length > 1 ? alts.map(([l, r]) => `<link rel="alternate" hreflang="${LANGS[l].tag}" href="${abs(r)}">`).join('') +
      `<link rel="alternate" hreflang="x-default" href="${abs(xdef)}">` : '') +
    `<meta property="og:type" content="website"><meta property="og:site_name" content="${esc(cfg.brand)}"><meta property="og:title" content="${esc(title)}">` +
    `<meta property="og:description" content="${esc(desc)}"><meta property="og:url" content="${abs(rel)}"><meta name="twitter:card" content="summary">` +
    (cfg.verification?.google && rel === pHome(lang) ? `<meta name="google-site-verification" content="${esc(verificationCode(cfg.verification.google))}">` : '') +
    `<link rel="icon" href="${BASE}assets/icon.svg" type="image/svg+xml"><link rel="stylesheet" href="${BASE}assets/style.css">` +
    (ld ? `<script type="application/ld+json">${jsonScript(ld)}</script>` : '') +
    `</head><body><a class="skip" href="#main">${esc(t('skip'))}</a><div class="wrap"><header class="top">` +
    `<a class="brand" href="${href(pHome(lang))}">${esc(cfg.brand)}</a>` +
    `<nav class="main" aria-label="${esc(cfg.brand)}"><a href="${href(pHome(lang))}#all">${esc(t('nav_countries'))}</a><a href="${href('en/about/')}"${english}>${esc(t('nav_about'))}</a>` +
    `<a href="${href('en/api/')}"${english}>${esc(t('nav_api'))}</a>${supported ? `<a href="#support">${esc(t('nav_support'))}</a>` : ''}</nav>` +
    `<details class="lang"><summary><span class="vh">${esc(t('language'))}${esc(t('colon'))} </span>${esc(L.label)}</summary><div>${
      LANG_LIST.filter((l) => l !== lang).map((l) => `<a href="${href(altOf[l] || pHome(l))}" hreflang="${LANGS[l].tag}" lang="${LANGS[l].tag}">${esc(LANGS[l].label)}</a>`).join('')}</div></details>` +
    `</header><main id="main">${crumbs ? `<nav class="crumbs" aria-label="${esc(t('crumbs'))}">${crumbs.map(([name, to]) => (to ? `<a href="${href(to)}">${esc(name)}</a>` : `<span>${esc(name)}</span>`)).join(' › ')}</nav>` : ''}` +
    `${body}${supportBox(t)}</main><footer><p>${esc(t('disclaimer'))}</p><p>${esc(t('footer_privacy'))} ` +
    `<a href="https://github.com/vacanza/holidays" rel="noopener">${esc(t('footer_data'))}</a>` +
    `${SOURCE ? ` · <a href="${esc(SOURCE)}" rel="noopener">${esc(t('source'))}</a>` : ''}</p></footer></div>` +
    (data ? `<script type="application/json" id="d">${jsonScript(data)}</script>` : '') +
    `<script type="module" src="${BASE}assets/app.js"></script></body></html>`;
  put(`${rel}index.html`, html);
  if (index) pages.push({ rel, alts });
  return html;
}

// --- page pieces ---------------------------------------------------------------------------------
function calendarHtml(locale, cc, lang, year, f) {
  let first = 0; // 0 = Monday … 6 = Sunday
  try { const l = new Intl.Locale('und', { region: cc }); first = (((l.getWeekInfo?.() ?? l.weekInfo)?.firstDay ?? 1) + 6) % 7; } catch { /* keep Monday */ }
  const wk = new Set(f.weekend), worked = new Set(f.worked), hol = new Map(f.rows.map((h) => [h[0], h]));
  const names = weekdayNames(locale, 'narrow'), full = weekdayNames(locale);
  const head = Array.from({ length: 7 }, (_, i) => `<th><abbr title="${esc(full[(first + i) % 7])}">${esc(names[(first + i) % 7])}</abbr></th>`).join('');
  let out = '';
  for (let m = 1; m <= 12; m++) {
    const mm = String(m).padStart(2, '0'), lead = (dow(toDay(`${year}-${mm}-01`)) - first + 7) % 7, last = daysInMonth(year, m);
    let cells = lead ? `<td colspan="${lead}"></td>` : '';
    for (let d = 1; d <= last; d++) {
      const iso = `${year}-${mm}-${String(d).padStart(2, '0')}`, h = hol.get(iso);
      const cls = h ? 'h' : wk.has(dow(toDay(iso))) && !worked.has(iso) ? 'w' : '';
      const name = h && esc(hname(cc, h, lang).primary); // in the cell too: a title alone is out of reach for touch and screen readers
      cells += `<td${cls ? ` class="${cls}"` : ''}${h ? ` title="${name}"` : ''}>${d}${h ? `<span class="vh"> ${name}</span>` : ''}</td>`;
      if ((lead + d) % 7 === 0 && d < last) cells += '</tr><tr>';
    }
    out += `<table data-m="${m}"><caption>${esc(monthName(locale, year, m))}</caption><thead><tr>${head}</tr></thead><tbody><tr>${cells}</tr></tbody></table>`;
  }
  return out;
}
const table = (head, rows, cls = '') => `<div class="tbl${cls}"><table>${head}<tbody>${rows}</tbody></table></div>`;
const regionLinks = (lang, cc, year, current) => OWN[cc].map((sd) => (sd === current
  ? `<li><b>${esc(sname(cc, sd))}</b></li>` : `<li><a href="${href(pYear(lang, cc, sd, nearestYear(cc, sd, year)))}">${esc(sname(cc, sd))}</a></li>`)).join('');

// --- year page -----------------------------------------------------------------------------------
function yearPage(lang, cc, sd, year) {
  const t = (k, v) => tr(lang, k, v, cc), locale = localeFor(lang, cc), f = facts(cc, sd, year);
  const country = cname(lang, cc), region = sd ? `${sname(cc, sd)}, ${country}` : country;
  const plan = f.plans[HEADLINE], n = f.count, years = yearsOf(cc, sd);
  const vars = { region, year, n, lw: f.lw.length, b: HEADLINE, d: plan.daysOff, wd: n - f.onWeekend, we: f.onWeekend, w: f.working };
  const labels = { col_period: t('col_period'), col_daysoff: t('col_daysoff'), col_leave: t('col_leave'), col_takeoff: t('col_takeoff') };
  const best = Math.max(0, ...f.br.map((b) => b.eff));

  const holidayRows = f.rows.map((h) => {
    const { primary, plang, secondary, slang } = hname(cc, h, lang);
    return `<tr${f.cal.gain[toDay(h[0]) - f.cal.start] ? '' : ' class="we"'}><td class="d">${esc(fmtLong(locale, h[0]))}</td><td>${esc(fmtWeekday(locale, h[0]))}</td><td>${nameTag('b', primary, plang)}${
      h[1] & 1 ? ` <span class="tag">≈ ${esc(t('tag_tentative'))}</span>` : ''}${h[1] & 2 ? ` <span class="tag">${esc(t('tag_observed'))}</span>` : ''}${
      secondary ? nameTag('small', secondary, slang, 'alt') : ''}</td></tr>`;
  }).join('');
  const otherRows = others(cc, sd, year).map((h) => {
    const { primary, plang, secondary, slang } = hname(cc, [h[0], 0, h[1]], lang);
    return `<tr><td class="d">${esc(fmtLong(locale, h[0]))}</td><td>${esc(fmtWeekday(locale, h[0]))}</td><td>${nameTag('span', primary, plang)}${
      secondary ? nameTag('small', secondary, slang, 'alt') : ''}</td></tr>`;
  }).join('');
  const planRows = BUDGETS.map((b) => {
    const p = f.plans[b];
    return `<tr><td class="n"><a href="?days=${b}#plan" data-days="${b}" rel="nofollow">${b}</a></td><td class="n">${p.daysOff}</td><td>${
      p.breaks.map((x) => `<span class="chip">${esc(fmtRange(locale, x.from, x.to, year))} <b>${x.len}</b></span>`).join(' ') || '–'}</td></tr>`;
  }).join('');
  const total = f.wd.reduce((a, m) => ({ days: a.days + m.days, weekend: a.weekend + m.weekend, holidays: a.holidays + m.holidays, working: a.working + m.working }),
    { days: 0, weekend: 0, holidays: 0, working: 0 });
  const workRows = f.wd.map((m) => `<tr><th scope="row">${esc(cap(monthName(locale, year, m.month), locale))}</th><td class="n">${m.days}</td><td class="n">${m.weekend}</td><td class="n">${m.holidays}</td><td class="n">${m.working}</td></tr>`).join('') +
    `<tr class="sum"><th scope="row">${esc(t('total'))}</th><td class="n">${total.days}</td><td class="n">${total.weekend}</td><td class="n">${total.holidays}</td><td class="n">${total.working}</td></tr>`;
  const stat = (label, value) => `<div class="stat"><span>${esc(cap(label, locale))}</span><b>${value}</b></div>`;
  const feed = `${SITE}/ics/${lang === 'en' ? '' : `${lang}/`}${SAFE[cc][sd]}.ics`; // holiday names in the page's language
  const showRegions = hasRegions(lang, cc);

  const body = `<h1>${esc(t('yr_title', vars))}</h1>` +
    `<p class="lead">${esc(t('yr_sum', vars))}${f.lieu ? ` ${esc(cap(t('st_lieu'), locale))}${esc(t('colon'))} ${f.lieu}.` : ''}${plan.daysOff ? ` ${esc(t('yr_sum_plan', vars))}` : ''} ${esc(t('yr_sum_work', vars))}</p>` +
    `<div class="stats">${stat(t('st_hol'), n)}${stat(t('st_lw'), f.lw.length)}${stat(t('st_plan', vars), plan.daysOff)}${stat(t('st_wd'), f.working)}</div>` +
    (!sd && showRegions ? `<p class="note">${esc(t('regions_note'))} <a href="#regions">${esc(t('hub_regions'))}</a></p>` : '') +
    `<section id="holidays"><h2>${esc(t('h_holidays', vars))}</h2>${table(`<thead><tr><th>${esc(t('col_date'))}</th><th>${esc(t('col_day'))}</th><th>${esc(t('col_holiday'))}</th></tr></thead>`, holidayRows)}${
      otherRows ? `<h3 id="other-days">${esc(t('h_other', vars))}</h3><p class="hint">${esc(t('other_intro'))}</p>${table(`<thead><tr><th>${esc(t('col_date'))}</th><th>${esc(t('col_day'))}</th><th>${esc(t('col_holiday'))}</th></tr></thead>`, otherRows)}` : ''}</section>` +
    `<section id="bridges"><h2>${esc(t('h_bridges', vars))}</h2><p>${esc(t(f.br.length ? 'bridges_intro' : 'bridges_none'))}</p>${
      f.br.length ? table(breaksHead(labels), breakRows(locale, year, f.br, best >= 3 ? best : 0, t('tag_best')), ' wide') : ''}</section>` +
    `<section id="long-weekends"><h2>${esc(t('h_longwe', vars))}</h2><p>${esc(t(f.lw.length ? 'longwe_intro' : 'longwe_none'))}</p>${
      f.lw.length ? table(`<thead><tr><th>${esc(t('col_period'))}</th><th class="n">${esc(t('col_daysoff'))}</th></tr></thead>`,
        f.lw.map((x) => `<tr><td>${esc(fmtRange(locale, x.from, x.to, year))}</td><td class="n">${x.len}</td></tr>`).join('')) : ''}</section>` +
    `<section id="plan"><h2>${esc(t('h_plan', vars))}</h2><p>${esc(t('plan_intro'))}</p>` +
    `<form class="plan" id="planner"><label>${esc(t('plan_budget'))}<input name="days" type="number" min="1" max="40" value="${HEADLINE}" inputmode="numeric" required></label>` +
    `<label>${esc(t('plan_minlen'))}<select name="min">${MIN_LENGTHS.map((x) => `<option value="${x}"${x === 4 ? ' selected' : ''}>${esc(t('plan_days', { n: x }))}</option>`).join('')}</select></label>` +
    `<button class="primary">${esc(t('plan_btn'))}</button></form><div id="plan-out" aria-live="polite" data-err="${esc(t('err_load'))}"></div><p class="hint">${esc(t('plan_note'))}</p>` +
    `<h3>${esc(t('plan_typical'))}</h3>${table(`<thead><tr><th class="n">${esc(t('col_leave'))}</th><th class="n">${esc(t('col_daysoff'))}</th><th>${esc(t('col_breaks'))}</th></tr></thead>`, planRows)}</section>` +
    `<section id="calendar"><h2>${esc(t('h_cal', vars))}</h2><p class="legend"><span><i class="h"></i>${esc(t('legend_holiday'))}</span><span><i class="w"></i>${esc(t('legend_weekend'))}</span>` +
    `<span><i class="l"></i>${esc(t('legend_leave'))}</span><span><i class="b"></i>${esc(t('legend_break'))}</span></p><div class="cal" id="cal">${calendarHtml(locale, cc, lang, year, f)}</div></section>` +
    `<section id="working-days"><h2>${esc(t('h_work', vars))}</h2>${table(`<thead><tr><th>${esc(t('col_month'))}</th><th class="n">${esc(t('col_days'))}</th><th class="n">${esc(t('col_weekends'))}</th><th class="n">${esc(t('col_hol'))}</th><th class="n">${esc(t('col_work'))}</th></tr></thead>`, workRows)}</section>` +
    `<section id="downloads"><h2>${esc(t('h_dl'))}</h2><p class="buttons"><button data-dl="ics">${esc(t('dl_ics'))}</button><button data-dl="xlsx">${esc(t('dl_xlsx'))}</button>` +
    `<button data-dl="csv">${esc(t('dl_csv'))}</button><button data-dl="print">${esc(t('dl_print'))}</button></p><p class="hint" id="dl-msg" role="status"></p>` +
    `<p><a href="${feed.replace(/^https?:/, 'webcal:')}">${esc(t('dl_sub'))}</a><br><code>${esc(feed)}</code></p><p class="hint">${esc(t('dl_hint'))}</p></section>` +
    `<nav class="more" aria-labelledby="more-h"><h2 id="more-h">${esc(t('other_years'))}</h2><ul class="grid">${years.map((y) => (y === year ? `<li><b>${y}</b></li>` : `<li><a href="${href(pYear(lang, cc, sd, y))}">${esc(region)} ${y}</a></li>`)).join('')}</ul>` +
    (showRegions ? `<h2 id="regions">${esc(t('other_regions', { country }))}</h2><ul class="grid">${sd ? `<li><a href="${href(pYear(lang, cc, '', nearestYear(cc, '', year)))}">${esc(t('whole_country'))}</a></li>` : ''}${regionLinks(lang, cc, year, sd)}</ul>` : '') + '</nav>';

  page({
    lang, cc, rel: pYear(lang, cc, sd, year), body,
    alts: LANG_LIST.filter((l) => hasPage(l, cc, sd)).map((l) => [l, pYear(l, cc, sd, year)]),
    title: t('yr_title', vars), desc: t('yr_desc', vars),
    crumbs: [[t('nav_countries'), pHome(lang)], [country, pHub(lang, cc)], ...(sd ? [[sname(cc, sd), pYear(lang, cc, sd, year)]] : []), [String(year)]],
    data: { y: year, loc: locale, lang, v: variant(lang, cc), w: f.weekend, id: SAFE[cc][sd], title: region,
      h: f.rows.map((h) => [h[0], hname(cc, h, lang).primary]), x: f.nearby, ...(f.worked.length ? { k: f.worked } : {}) },
  });
}

/**
 * An address that was handed out once always leads somewhere. A year that is no longer kept and a
 * region that has no page of its own any more lead to the country page, a region with a new code
 * to its new address, and a country that is gone to the home page.
 */
function forwards(lang) {
  for (const cc of Object.keys(SLUG[lang])) {
    const here = COUNTRY_SET[lang].has(cc), hub = pHub(lang, cc);
    if (!here) forward(lang, hub, pHome(lang));
    for (const [sd, slug] of [['', ''], ...(showsRegions(lang, cc) ? Object.entries(KEPT.regions[cc] || {}) : [])]) {
      const heir = here && slug && heirOf(cc, sd);
      for (let y = cfg.firstYear; y <= Y2; y++) {
        const rel = `${hub}${slug && `${slug}/`}${y}/`;
        if (sizes.has(`${rel}index.html`)) continue;
        if (heir && yearsOf(cc, heir).includes(y)) forward(lang, rel, pYear(lang, cc, heir, y), cc);
        else forward(lang, rel, here ? hub : pHome(lang), here ? cc : '');
      }
    }
  }
}
function forward(lang, rel, to, cc = '') {
  const vars = { region: cc && cname(lang, cc), n: COUNTRIES[lang].length, y1: Y1, y2: Y2 }, title = tr(lang, cc ? 'hub_title' : 'home_title', vars, cc);
  put(`${rel}index.html`, `<!doctype html><html lang="${LANGS[lang].tag}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>${esc(title)}</title><link rel="canonical" href="${abs(to)}"><meta http-equiv="refresh" content="0;url=${href(to)}"></head><body><h1><a href="${href(to)}">${esc(title)}</a></h1></body></html>`);
}

// --- country page --------------------------------------------------------------------------------
function hubPage(lang, cc) {
  const t = (k, v) => tr(lang, k, v, cc), locale = localeFor(lang, cc), country = cname(lang, cc);
  const vars = { region: country, y1: Y1, y2: Y2 };
  const cards = yearsOf(cc, '').map((y) => {
    const f = facts(cc, '', y);
    return `<li><a href="${href(pYear(lang, cc, '', y))}"><b>${y}</b><span>${esc(cap(t('st_hol'), locale))}${esc(t('colon'))} ${f.count} · ${esc(cap(t('st_lw'), locale))}${esc(t('colon'))} ${f.lw.length} · ${esc(cap(t('st_wd'), locale))}${esc(t('colon'))} ${f.working}</span></a></li>`;
  }).join('');
  const same = subdivs(cc).filter((sd) => !OWN[cc].includes(sd)).map((sd) => sname(cc, sd));
  let regions = '';
  if (hasRegions(lang, cc)) {
    regions = `<h2 id="regions">${esc(t('hub_regions'))}</h2><p>${esc(t('regions_note'))}</p><ul class="grid">${regionLinks(lang, cc, THIS_YEAR)}</ul>` +
      (same.length ? `<p class="hint">${esc(t('hub_same'))}${esc(t('colon'))} ${esc(same.join(', '))}</p>` : '');
  } else if (OWN[cc].length) {
    regions = `<h2 id="regions">${esc(t('hub_regions'))}</h2><p>${esc(t('regions_note'))}</p><p><a href="${href(pHub('en', cc))}#regions" hreflang="en">${esc(t('hub_regions'))} (English)</a></p>`;
  }
  const body = `<h1>${esc(t('hub_h1', vars))}</h1><p class="lead">${esc(t('hub_desc', vars))}</p>` +
    `<p id="next" class="next" hidden data-in="${esc(t('in_days'))}" data-today="${esc(t('today'))}" data-tomorrow="${esc(t('tomorrow'))}">${esc(t('hub_next'))}${esc(t('colon'))} <b></b> · <time></time> · <i></i></p>` +
    `<h2>${esc(t('hub_years'))}</h2><ul class="cards">${cards}</ul>${regions}`;
  page({
    lang, cc, rel: pHub(lang, cc), body,
    alts: LANG_LIST.filter((l) => hasPage(l, cc)).map((l) => [l, pHub(l, cc)]),
    title: t('hub_title', vars), desc: t('hub_desc', vars),
    crumbs: [[t('nav_countries'), pHome(lang)], [country]],
    data: { loc: locale, lang, up: YEARS.flatMap((y) => (DATA[cc].regions[''][y] || []).map((h) => [h[0], hname(cc, h, lang).primary])) },
  });
}

// --- home, about, API docs, 404 --------------------------------------------------------------------
function homeBody(lang) {
  const t = (k, v) => tr(lang, k, v), locale = LANGS[lang].locale, collator = new Intl.Collator(locale);
  const link = (cc) => `<li><a href="${href(pHub(lang, cc))}">${esc(cname(lang, cc))}</a></li>`;
  const popular = (lang === 'en' ? POPULAR_EN : [...new Set([...(NATIVE[lang] || []), ...COMMON])]).filter((cc) => COUNTRY_SET[lang].has(cc)).slice(0, 16);
  const all = [...COUNTRIES[lang]].sort((a, b) => collator.compare(cname(lang, a), cname(lang, b)));
  return `<h1>${esc(t('home_h1'))}</h1><p class="lead">${esc(t('home_lead'))}</p>` +
    `<p><input type="search" id="q" placeholder="${esc(t('home_search'))}" aria-label="${esc(t('home_search'))}" autocomplete="off"></p>` +
    `<h2>${esc(t('home_popular'))}</h2><ul class="grid">${popular.map(link).join('')}</ul>` +
    `<h2 id="all">${esc(t('home_all'))}</h2><ul class="grid" id="list">${all.map(link).join('')}</ul>` +
    (lang === 'en' ? '' : `<p><a href="${href(pHome('en'))}#all" hreflang="en">${esc(t('home_more'))}</a></p>`) +
    `<h2>${esc(t('home_how_h'))}</h2><ol class="how"><li>${esc(t('home_how_1', { n: ALL.length }))}</li><li>${esc(t('home_how_2'))}</li><li>${esc(t('home_how_3'))}</li></ol>`;
}
function homePage(lang) {
  const t = (k, v) => tr(lang, k, v), vars = { n: COUNTRIES[lang].length, y1: Y1, y2: Y2 }; // the countries this language lists
  page({ lang, rel: pHome(lang), alts: LANG_LIST.map((l) => [l, pHome(l)]), body: homeBody(lang),
    title: `${t('home_title', vars)} | ${cfg.brand}`, desc: t('home_desc', vars) });
}

function aboutPage() {
  const regionCount = ALL.reduce((a, cc) => a + subdivs(cc).length, 0), c = cfg.contact || {};
  const contact = [c.name, c.address, c.email && `<a href="mailto:${esc(c.email)}">${esc(c.email)}</a>`].filter(Boolean);
  const body = `<h1>About ${esc(cfg.brand)}</h1>
<p class="lead">${esc(cfg.brand)} shows the public holidays of ${ALL.length} countries and ${regionCount} regions, and works out how to turn a few days of leave into long breaks. It is free, has no ads and does not track you.</p>
<h2>How the dates are produced</h2>
<p>Holiday dates come from the open-source <a href="https://github.com/vacanza/holidays" rel="noopener">python-holidays</a> library (version ${esc(meta.holidaysVersion)}), using its “public holiday” category and each country's own weekend days. The site is rebuilt automatically twice a month from the newest release of that library, so corrections and law changes arrive without anyone editing a page.</p>
<p>Days that are free for some people only (optional days, half days, bank holidays, holidays of one religion or of some municipalities) are listed separately on each year's page. They are never counted as public holidays in the figures and plans.</p>
<p>Holidays that follow a lunar calendar are announced close to the date in many countries. Those dates are estimates and are marked with ≈. A “day in lieu” is the working day off that replaces a holiday falling on a weekend; it is listed with the holidays and counted as a day off, but not as a public holiday of its own.</p>
<p>Some countries, China and Hungary among them, make a long break out of a holiday by giving an extra day off and working on a Saturday or Sunday instead. Those weekend days count as working days here, and the pages use each region's own weekend where it differs from the rest of the country. A year the data does not cover yet gets no page until it does.</p>
<h2>How the planning works</h2>
<ul>
<li><b>Long weekend:</b> three or more consecutive days off that include a public holiday on a working day and need no leave.</li>
<li><b>Bridge day:</b> a working day next to a public holiday. A bridge is listed when every day of leave gives you at least two days off.</li>
<li><b>Leave planner:</b> for the number of leave days you enter, it finds the set of breaks with the most days off in total. The result is exact, not a guess: every combination of breaks is compared. Every break includes a public holiday on a working day, lasts at least the length you choose (four days by default) and uses at most ten leave days. Leave days that cannot be attached to a holiday are left for you to place.</li>
</ul>
<p>The planner assumes you work on all of your country's working days. Shift work, part-time schedules, company closures, regional or sector agreements and optional holidays are not modelled.</p>
<h2>Accuracy</h2>
<p>The data is maintained by volunteers and can contain mistakes. Nothing here is legal advice. Check with your employer or an official source before you book anything.${SOURCE ? ` Found an error? <a href="${esc(SOURCE)}/issues" rel="noopener">Report it</a>.` : ''}</p>
<h2 id="privacy">Privacy</h2>
<p>This site sets no cookies, has no analytics, no advertising and no accounts. The leave planner and all downloads run in your browser; what you enter is never sent anywhere. The pages are hosted on GitHub Pages, and GitHub, as the host, receives technical data such as your IP address when you load a page (<a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement" rel="noopener">GitHub privacy statement</a>).</p>
<h2>Licences</h2>
<p>The site's code is MIT-licensed${SOURCE ? ` (<a href="${esc(SOURCE)}" rel="noopener">source</a>)` : ''}. Holiday data: python-holidays, MIT licence, © its contributors. Country names: Unicode CLDR. You may reuse the data, including the <a href="${href('en/api/')}">JSON files and calendar feeds</a>.</p>
<h2>Who runs this</h2>
<p>An independent project that is generated and updated automatically, built with the help of AI tools.${contact.length ? ` Contact: ${contact.map((x) => (x.startsWith('<a') ? x : esc(x))).join(', ')}.` : ''}</p>`;
  page({ lang: 'en', rel: 'en/about/', body, title: `About ${cfg.brand}: data, method and privacy`,
    desc: `How ${cfg.brand} computes public holidays, bridge days and leave plans, where the data comes from, and what it does with your data (nothing).`,
    crumbs: [['Countries', pHome('en')], ['About']] });
}

function apiPage() {
  const cc = LIVE.has('BE') ? 'BE' : ALL[0];
  const sample = JSON.stringify(apiDoc(cc, '', nearestYear(cc, '', THIS_YEAR)), null, 1).split('\n').slice(0, 22).join('\n');
  const body = `<h1>Public holiday API and calendar feeds</h1>
<p class="lead">Static JSON files and iCalendar feeds for ${ALL.length} countries and their regions. No key, no sign-up, no rate limit beyond fair use, and cross-origin requests are allowed.</p>
<h2>JSON</h2>
<p><code>${esc(SITE)}/api/v1/{id}/{year}.json</code></p>
<p><code>{id}</code> is an ISO country code such as <code>BE</code>, or a region id such as <code>DE-BY</code>. All ids are listed in <a href="${href('api/v1/index.json')}"><code>api/v1/index.json</code></a>, each with the years it has. Years ${Y1} to ${Y2} are available: a year is added every January and at most ${cfg.maxYears} years are kept. A year the data does not cover yet has no file.</p>
<pre><code>${esc(sample)}\n …</code></pre>
<ul>
<li><code>weekend</code>: ISO weekday numbers, 1 = Monday … 7 = Sunday.</li>
<li><code>holidays[].tentative</code>: the date is an estimate (lunar calendars). <code>observed</code>: a day in lieu, or the day a holiday was moved to.</li>
<li><code>holiday_count</code>: the public holidays of the year, without the days in lieu that <code>holidays</code> also lists.</li>
<li><code>working_weekend_days</code>: weekend days that are worked to make up for a day off. They count as working days.</li>
<li><code>other_days</code>: days that are free for some people only (optional days, half days, bank or religious holidays). They are not part of any figure or plan.</li>
<li><code>long_weekends</code>: breaks of three or more days that need no leave.</li>
<li><code>bridge_days</code>: breaks around a holiday, with the working days to take off and the days off gained per leave day.</li>
<li><code>working_days</code>: per month (January first) and in total.</li>
<li><code>leave_plans</code>: the best set of breaks for ${BUDGETS.join(', ')} days of leave.</li>
</ul>
<h2>Calendar feeds</h2>
<p><code>${esc(SITE)}/ics/{id}.ics</code> is a subscribable calendar with all holidays from ${Y1 - 1} to ${Y2 + 1}, named in English where the data has English names. Subscribe to it in Google Calendar, Outlook or Apple Calendar and it keeps itself up to date. The same feed with names in another language of this site is at <code>/ics/{language}/{id}.ics</code> (for example <code>/ics/de/DE-BY.ics</code>) for the places that have pages in that language.</p>
<h2>Terms</h2>
<p>Free to use, also commercially, under the MIT licence of the underlying <a href="https://github.com/vacanza/holidays" rel="noopener">python-holidays</a> data. Provided as is, without warranty. Please cache responses; the files change at most once a month.${supported ? ' If your product depends on this, please consider <a href="#support">supporting the project</a>.' : ''}</p>`;
  page({ lang: 'en', rel: 'en/api/', body, title: `Free public holiday API (JSON and iCal) | ${cfg.brand}`,
    desc: `Free static JSON API and iCal feeds with public holidays, long weekends, bridge days and working days for ${ALL.length} countries. No key needed.`,
    crumbs: [['Countries', pHome('en')], ['API']] });
}

// --- machine-readable outputs ----------------------------------------------------------------------
const isoWeekday = (d) => d + 1; // Monday = 0 … Sunday = 6  ->  ISO 1 … 7
function apiDoc(cc, sd, year) {
  const f = facts(cc, sd, year);
  const slim = (b) => ({ from: b.from, to: b.to, days_off: b.len, leave_days: b.leave });
  return {
    id: SAFE[cc][sd], country: cc, subdivision: sd || null, name: sd ? sname(cc, sd) : cname('en', cc), year,
    weekend: f.weekend.map(isoWeekday),
    working_weekend_days: f.worked.filter((d) => +d.slice(0, 4) === year),
    holiday_count: f.count,
    holidays: f.rows.map((h) => ({ date: h[0], name: h[2]._, ...(h[2].en ? { name_en: h[2].en } : {}), tentative: !!(h[1] & 1), observed: !!(h[1] & 2) })),
    other_days: others(cc, sd, year).map((h) => ({ date: h[0], name: h[1]._, ...(h[1].en ? { name_en: h[1].en } : {}) })),
    long_weekends: f.lw.map((x) => ({ from: x.from, to: x.to, days_off: x.len })),
    bridge_days: f.br.map((b) => ({ ...slim(b), days_off_per_leave_day: b.eff })),
    working_days: { total: f.working, months: f.wd.map((m) => m.working) },
    leave_plans: Object.fromEntries(BUDGETS.map((b) => [b, { leave_used: f.plans[b].used, days_off: f.plans[b].daysOff, breaks: f.plans[b].breaks.map(slim) }])),
    source: 'python-holidays', license: 'MIT', // the release is named once, in index.json
  };
}
function machineOutputs() {
  const index = { version: 1, source: `python-holidays ${meta.holidaysVersion}`, license: 'MIT', years: YEARS, countries: [] };
  const same = (a, b) => a.join() === b.join();
  for (const cc of ALL) {
    const c = DATA[cc], feedYears = Object.keys(c.regions['']).map(Number).sort(), years = yearsOf(cc, '');
    index.countries.push({ id: cc, name: cname('en', cc), weekend: weekendOf(cc, '', Y2).map(isoWeekday), years,
      subdivisions: subdivs(cc).map((sd) => ({ id: SAFE[cc][sd], code: sd, name: sname(cc, sd),
        ...(same(weekendOf(cc, sd, Y2), weekendOf(cc, '', Y2)) ? {} : { weekend: weekendOf(cc, sd, Y2).map(isoWeekday) }),
        ...(same(yearsOf(cc, sd), years) ? {} : { years: yearsOf(cc, sd) }) })) });
    // People subscribe to feeds and build on the API, so a code that was replaced goes on working.
    const replaced = Object.keys(RSLUG[cc]).filter((sd) => !c.regions[sd] && heirOf(cc, sd)).map((sd) => [SAFE[cc][sd], heirOf(cc, sd)]);
    for (const [id, sd] of [...['', ...subdivs(cc)].map((code) => [SAFE[cc][code], code]), ...replaced]) {
      for (const y of yearsOf(cc, sd)) put(`api/v1/${id}/${y}.json`, JSON.stringify(apiDoc(cc, sd, y)));
      // One feed per language that shows the place, with the holiday names of that language.
      for (const l of LANG_LIST) {
        if (!COUNTRY_SET[l].has(cc) || (sd && !showsRegions(l, cc))) continue;
        const place = `${sd ? `${sname(cc, sd)}, ` : ''}${cname(l, cc)}`;
        put(`ics/${l === 'en' ? '' : `${l}/`}${id}.ics`, buildIcs({ name: `${place}${tr(l, 'colon')} ${tr(l, 'st_hol', undefined, cc)}`, id, year: Y1,
          holidays: feedYears.flatMap((y) => (c.regions[sd][y] || []).map((h) => ({ date: h[0], name: hname(cc, h, l).primary }))) }));
      }
    }
  }
  put('api/v1/index.json', JSON.stringify(index));
}

function sitemap() {
  const urls = pages.map(({ rel, alts }) => `<url><loc>${abs(rel)}</loc>${alts.length > 1
    ? alts.map(([l, r]) => `<xhtml:link rel="alternate" hreflang="${LANGS[l].tag}" href="${abs(r)}"/>`).join('') : ''}</url>`);
  const CHUNK = 20000, files = [];
  for (let i = 0; i < urls.length; i += CHUNK) {
    const name = `sitemap-${files.length + 1}.xml`;
    files.push(name);
    put(name, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.slice(i, i + CHUNK).join('\n')}\n</urlset>\n`);
  }
  put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${files.map((f) => `<sitemap><loc>${abs(f)}</loc></sitemap>`).join('\n')}\n</sitemapindex>\n`);
  put('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`);
}

function assets() {
  for (const f of fs.readdirSync(path.join(ROOT, 'src/assets'))) put(`assets/${f}`, fs.readFileSync(path.join(ROOT, 'src/assets', f)));
  for (const f of fs.readdirSync(path.join(ROOT, 'src/lib'))) { // browsers get the same modules, as .js
    put(`assets/lib/${f.replace(/\.mjs$/, '.js')}`, read(`src/lib/${f}`).replace(/(from\s+'\.\/[\w-]+)\.mjs'/g, "$1.js'"));
  }
  const CLIENT = /^(plan_result|plan_none|colon|col_(period|daysoff|leave|takeoff|date|day|holiday)|legend_(holiday|weekend)|xl_\w+)(@\w+)?$/;
  for (const l of LANG_LIST) put(`assets/t/${l}.json`, JSON.stringify(Object.fromEntries(Object.entries(STRINGS[l]).filter(([k]) => CLIENT.test(k)))));
  if (cfg.indexNowKey) put(`${cfg.indexNowKey}.txt`, cfg.indexNowKey);
  put('.nojekyll', '');
  const { hostname, pathname } = new URL(`${SITE}/`); // this file tells GitHub Pages about a domain of one's own
  if (ownSite && pathname === '/' && !hostname.endsWith('.github.io')) put('CNAME', `${hostname}\n`);
}

// --- run -------------------------------------------------------------------------------------------
const started = Date.now();
for (const lang of LANG_LIST) {
  homePage(lang);
  for (const cc of COUNTRIES[lang]) {
    hubPage(lang, cc);
    for (const sd of ['', ...(hasRegions(lang, cc) ? OWN[cc] : [])]) {
      for (const y of yearsOf(cc, sd)) yearPage(lang, cc, sd, y);
    }
  }
  forwards(lang);
}
aboutPage();
apiPage();
// The root shows the English home page; unknown URLs get a small page that points home.
put('index.html', written('en/index.html'));
page({ lang: 'en', rel: '404/', index: false, title: `Page not found | ${cfg.brand}`, desc: 'This page does not exist. Choose a language to go to the list of countries.',
  body: `<h1>${esc(STRINGS.en.nf_h)}</h1><ul class="grid">${LANG_LIST.map((l) => `<li><a href="${href(pHome(l))}" lang="${LANGS[l].tag}">${esc(LANGS[l].label)}${esc(tr(l, 'colon'))} ${esc(STRINGS[l].nf_p)}</a></li>`).join('')}</ul>` });
put('404.html', written('404/index.html'));
fs.rmSync(path.join(TMP, '404'), { recursive: true });
sizes.delete('404/index.html');
machineOutputs();
sitemap();
assets();

let bytes = 0;
for (const n of sizes.values()) bytes += n;
const BUDGET = (Number(cfg.maxSiteMB) || 700) * 1048576; // free hosting takes 1 GB
if (bytes > BUDGET && YEARS.length > KEEP) { // too big: render again without the oldest year
  fs.rmSync(TMP, { recursive: true, force: true });
  console.log(`${(bytes / 1048576).toFixed(0)} MB is over the budget of ${BUDGET / 1048576} MB: rendering again without ${Y1}.`);
  const again = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { stdio: 'inherit', env: { ...process.env, DROP_YEARS: String(DROP + 1) } });
  process.exit(again.status ?? 1);
}
fs.rmSync(OUT, { recursive: true, force: true });
fs.renameSync(TMP, OUT);
fs.writeFileSync(path.join(ROOT, 'build/data/urls.txt'), pages.map((p) => abs(p.rel)).join('\n') + '\n');
fs.writeFileSync(path.join(ROOT, 'build/data/site.txt'), `${SITE}\n`);
fs.writeFileSync(path.join(ROOT, 'build/data/sponsors.txt'), `${SUPPORT.sponsors}\n`); // for status.json
console.log(`${pages.length} pages, ${sizes.size} files, ${(bytes / 1048576).toFixed(1)} MB -> dist/ (${SITE}, ${((Date.now() - started) / 1000).toFixed(1)}s)`);

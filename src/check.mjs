// The holiday data is written by outside code (the python-holidays package). Before a page is
// rendered from it, its shape is checked here: codes, dates and numbers must look exactly as
// expected. Names are free text: control characters are taken out of them here, and they are
// escaped wherever they are shown. After that, checkCoverage() tells whether anything is missing.
import { daysInMonth } from './lib/dates.mjs';

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YEAR = /^\d{4}$/;
const LANG = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8}){0,3}$/; // en_US, and sr_Latn_RS should it ever come
const VERSION = /^[0-9][0-9A-Za-z.]{0,39}$/; // the same rule as in build/publish.sh

const isDate = (v) => typeof v === 'string' && ISO.test(v) && +v.slice(8) <= daysInMonth(+v.slice(0, 4), +v.slice(5, 7));
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isCode = (v) => typeof v === 'string' && v.length <= 40 && !(v in {}) && !v.startsWith('__') && !/[\p{Cc}\p{Cs}]/u.test(v);
const plain = (text) => text.replace(/\p{Cc}+/gu, ' ').trim(); // no line breaks, tabs or other control characters

/** Throws an Error that names the first thing that is not as expected. */
export function checkData(meta, load) {
  const fail = (where, what) => { throw new Error(`holiday data: ${where}: ${what}`); };
  const need = (ok, where, what) => { if (!ok) fail(where, what); };

  need(isMap(meta), 'meta.json', 'not an object');
  need(typeof meta.holidaysVersion === 'string' && VERSION.test(meta.holidaysVersion), 'meta.json', 'bad version');
  const years = meta.years;
  need(Array.isArray(years) && years.length >= 1 && years.length <= 12 && years.every((y, i) => isInt(y, 2000, 2200) && (i === 0 || y === years[i - 1] + 1)),
    'meta.json', 'years must be a short run of consecutive years');
  const codes = meta.countries;
  need(Array.isArray(codes) && codes.length <= 400 && codes.every((c) => typeof c === 'string' && /^[A-Z]{2}$/.test(c)) && new Set(codes).size === codes.length,
    'meta.json', 'countries must be distinct two-letter codes');

  const names = (v, where) => {
    need(isMap(v) && isText(v._, 600), where, 'a holiday needs a name');
    for (const [lang, name] of Object.entries(v)) {
      need((lang === '_' || LANG.test(lang)) && isText(name, 600), where, `bad name entry ${JSON.stringify(lang)}`);
      v[lang] = plain(name);
    }
    need(v._ !== '', where, 'a holiday needs a name');
  };
  const weekend = (v, where) => need(Array.isArray(v) && v.length >= 1 && v.length <= 4 && v.every((d) => isInt(d, 0, 6)) && new Set(v).size === v.length, where, 'bad weekend');
  const perYear = (v, where, each) => {
    need(isMap(v), where, 'not an object');
    for (const [year, value] of Object.entries(v)) {
      need(YEAR.test(year) && +year >= years[0] - 1 && +year <= years.at(-1) + 1, where, `bad year ${JSON.stringify(year)}`);
      each(value, `${where} ${year}`, year);
    }
  };
  const perRegion = (v, where, each) => {
    need(isMap(v) && Object.keys(v).length <= 400, where, 'not an object');
    for (const [sd, value] of Object.entries(v)) { need(isCode(sd), where, `bad region code ${JSON.stringify(sd)}`); each(value, `${where} [${sd}]`); }
  };
  const days = (rows, where, year, width) => {
    need(Array.isArray(rows) && rows.length <= 400, where, 'not a list');
    let last = '';
    for (const row of rows) {
      need(Array.isArray(row) && row.length === width && isDate(row[0]) && row[0].startsWith(`${year}-`), where, 'bad date');
      need(row[0] > last, where, 'dates out of order');
      last = row[0];
      if (width === 3) need(isInt(row[1], 0, 3), where, 'bad flags');
      names(row[width - 1], `${where} ${row[0]}`);
    }
  };

  const data = {};
  let regions = 0;
  for (const cc of codes) {
    const c = load(cc), at = `countries/${cc}.json`;
    need(isMap(c) && c.code === cc, at, 'wrong country code');
    need(isMap(c.regionNames) && Object.entries(c.regionNames).every(([sd, n]) => isCode(sd) && isText(n, 200)), at, 'bad region names');
    for (const sd of Object.keys(c.regionNames)) c.regionNames[sd] = plain(c.regionNames[sd]);
    weekend(c.weekend, at);
    perRegion(c.weekends ?? {}, `${at} weekends`, (v, where) => perYear(v, where, weekend));
    perRegion(c.workdays ?? {}, `${at} workdays`, (v, where) => need(Array.isArray(v) && v.length <= 400 && v.every(isDate), where, 'bad dates'));
    perRegion(c.lieu ?? {}, `${at} lieu`, (v, where) => perYear(v, where, (n, w) => need(isInt(n, 0, 400), w, 'bad number')));
    need(c.defaultLang === '' || (typeof c.defaultLang === 'string' && LANG.test(c.defaultLang)), at, 'bad default language');
    need(Array.isArray(c.nameLangs) && c.nameLangs.length <= 40 && c.nameLangs.every((l) => typeof l === 'string' && LANG.test(l)), at, 'bad name languages');
    need(isMap(c.regions) && isMap(c.regions['']), at, 'no national holidays');
    perRegion(c.regions, `${at} regions`, (v, where) => perYear(v, where, (rows, w, year) => days(rows, w, year, 3)));
    perRegion(c.others ?? {}, `${at} others`, (v, where) => perYear(v, where, (rows, w, year) => days(rows, w, year, 2)));
    regions += Object.keys(c.regions).length - 1;
    data[cc] = c;
  }
  need(regions <= 2000, 'countries', `${regions} regions are more than this site is made for`);
  return data;
}

// What complete data has: [what, how many there were in December 2026, how many there must be].
// A release with clearly less of something is broken, however well-formed the rest is; the build
// then goes back to the last good one. The numbers hardly move with the years: the data of 2026,
// asked for any page years up to 2064, stays within 3 % of them.
const COVERAGE = [
  ['countries with holidays', 246, 234],
  ['countries with holidays in every year', 245, 222],
  ['holidays in the year with the fewest', 3373, 2850],
  ['regions', 660, 600],
  ['regions with a name', 641, 580],
  ['countries with holiday names in English', 168, 140],
  ['countries with estimated dates in the last year', 77, 50],
  ['countries with moved holidays or days in lieu', 117, 80],
  ['countries with days off for some people only', 63, 40],
  ['countries with a weekend on Friday', 20, 10],
  ['national days on their date', 37, 34],
  ['large countries with holidays in every year', 38, 38],
  ['federal countries with their states', 10, 10],
];
// Days that are holidays every year, whatever the weekday. A few may go: laws do change.
export const NATIONAL = { US: '07-04', GB: '12-25', CA: '07-01', AU: '04-25', IE: '03-17', NZ: '12-25', IN: '08-15', ZA: '12-25', SG: '08-09',
  DE: '10-03', AT: '10-26', CH: '08-01', LU: '06-23', FR: '07-14', BE: '07-21', NL: '12-25', IT: '08-15', PT: '04-25', BR: '09-07', PL: '11-11',
  SE: '06-06', NO: '05-17', DK: '12-25', FI: '12-06', MX: '09-16', AR: '07-09', CL: '09-18', PE: '07-28', JP: '01-01', KR: '08-15', CN: '10-01',
  TR: '10-29', GR: '03-25', CZ: '10-28', HU: '08-20', HR: '05-30', RO: '12-01' };

// How many of their states at least; today they have 57, 17, 13, 10, 28, 36, 27, 9, 20 and 4.
export const STATES = { US: 45, DE: 15, CA: 12, AU: 8, BR: 24, IN: 28, CH: 24, AT: 8, ES: 15, GB: 3 };

/** Throws an Error that says what is missing. */
export function checkCoverage(years, data) {
  const all = Object.values(data), rows = (c, y) => c.regions[''][y] || [], count = (test) => all.filter(test).length;
  const anyRow = (test) => count((c) => years.some((y) => rows(c, y).some(test)));
  const regions = all.flatMap((c) => Object.keys(c.regions).filter(Boolean).map((sd) => [sd, c.regionNames[sd]]));
  const have = [
    count((c) => years.some((y) => rows(c, y).length)),
    count((c) => years.every((y) => rows(c, y).length)),
    Math.min(...years.map((y) => all.reduce((n, c) => n + rows(c, y).length, 0))),
    regions.length,
    regions.filter(([sd, name]) => name && name !== sd).length,
    anyRow((h) => h[2].en),
    count((c) => rows(c, years.at(-1)).some((h) => h[1] & 1)),
    anyRow((h) => h[1] & 2),
    count((c) => Object.keys(c.others ?? {}).length),
    count((c) => c.weekend.includes(4)),
    Object.entries(NATIONAL).filter(([cc, day]) => data[cc] && years.every((y) => rows(data[cc], y).some((h) => h[0] === `${y}-${day}`))).length,
    Object.keys({ ...NATIONAL, ...STATES }).filter((cc) => data[cc] && years.every((y) => rows(data[cc], y).length)).length,
    Object.entries(STATES).filter(([cc, least]) => data[cc] && Object.keys(data[cc].regions).length - 1 >= least).length,
  ];
  const short = COVERAGE.flatMap(([what, , least], i) => (have[i] < least ? [`${have[i]} ${what} (at least ${least} expected)`] : []));
  if (short.length) throw new Error(`holiday data: incomplete: ${short.join('; ')}`);
  return have;
}

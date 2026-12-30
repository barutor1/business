// The holiday data is written by outside code (the python-holidays package). Before a page is
// rendered from it, its shape is checked here: codes, dates and numbers must look exactly as
// expected. Names are free text: control characters are taken out of them here, and they are
// escaped wherever they are shown.

const ISO = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const YEAR = /^\d{4}$/;
const LANG = /^[A-Za-z]{2,3}([_-][A-Za-z0-9]{2,8})?$/;
const VERSION = /^[0-9][0-9A-Za-z.]{0,39}$/; // the same rule as in build/publish.sh

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isCode = (v) => typeof v === 'string' && v.length <= 40 && !v.startsWith('__') && !/[\p{Cc}\p{Cs}]/u.test(v);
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
    for (const [year, value] of Object.entries(v)) { need(YEAR.test(year), where, `bad year ${JSON.stringify(year)}`); each(value, `${where} ${year}`, year); }
  };
  const perRegion = (v, where, each) => {
    need(isMap(v) && Object.keys(v).length <= 400, where, 'not an object');
    for (const [sd, value] of Object.entries(v)) { need(isCode(sd), where, `bad region code ${JSON.stringify(sd)}`); each(value, `${where} [${sd}]`); }
  };
  const days = (rows, where, year, width) => {
    need(Array.isArray(rows) && rows.length <= 400, where, 'not a list');
    let last = '';
    for (const row of rows) {
      need(Array.isArray(row) && row.length === width && typeof row[0] === 'string' && ISO.test(row[0]) && row[0].startsWith(`${year}-`), where, 'bad date');
      need(row[0] >= last, where, 'dates out of order');
      last = row[0];
      if (width === 3) need(isInt(row[1], 0, 3), where, 'bad flags');
      names(row[width - 1], `${where} ${row[0]}`);
    }
  };

  const data = {};
  for (const cc of codes) {
    const c = load(cc), at = `countries/${cc}.json`;
    need(isMap(c) && c.code === cc, at, 'wrong country code');
    need(isMap(c.regionNames) && Object.entries(c.regionNames).every(([sd, n]) => isCode(sd) && isText(n, 200)), at, 'bad region names');
    for (const sd of Object.keys(c.regionNames)) c.regionNames[sd] = plain(c.regionNames[sd]);
    weekend(c.weekend, at);
    perRegion(c.weekends ?? {}, `${at} weekends`, (v, where) => perYear(v, where, weekend));
    perRegion(c.workdays ?? {}, `${at} workdays`, (v, where) => need(Array.isArray(v) && v.length <= 400 && v.every((d) => typeof d === 'string' && ISO.test(d)), where, 'bad dates'));
    perRegion(c.lieu ?? {}, `${at} lieu`, (v, where) => perYear(v, where, (n, w) => need(isInt(n, 0, 400), w, 'bad number')));
    need(c.defaultLang === '' || (typeof c.defaultLang === 'string' && LANG.test(c.defaultLang)), at, 'bad default language');
    need(Array.isArray(c.nameLangs) && c.nameLangs.length <= 40 && c.nameLangs.every((l) => typeof l === 'string' && LANG.test(l)), at, 'bad name languages');
    need(isMap(c.regions) && isMap(c.regions['']), at, 'no national holidays');
    perRegion(c.regions, `${at} regions`, (v, where) => perYear(v, where, (rows, w, year) => days(rows, w, year, 3)));
    perRegion(c.others ?? {}, `${at} others`, (v, where) => perYear(v, where, (rows, w, year) => days(rows, w, year, 2)));
    data[cc] = c;
  }
  return data;
}

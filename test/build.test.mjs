import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify, okSlug, assign } from '../src/slugs.mjs';
import { checkData, checkCoverage, NATIONAL, STATES } from '../src/check.mjs';
import { webAddress, siteAddress, githubName, verificationCode } from '../src/config.mjs';
import { readAnswer, sponsorsPageOpen } from '../src/sponsors.mjs';

test('a new place always gets a usable address, whatever it is called', () => {
  const names = { long: 'Autonomous Region of ' + 'Very Long Official Name '.repeat(20), api: 'API', year: '2027', odd: '???', twin: 'Bavaria', twin2: 'Bavaria' };
  const made = assign({}, Object.keys(names), (k) => slugify(names[k]));
  for (const slug of Object.values(made)) assert.ok(okSlug(slug), slug);
  assert.equal(new Set(Object.values(made)).size, Object.keys(names).length);
  assert.ok(made.long.length <= 60 && made.long.startsWith('autonomous-region-of-very-long'));
  assert.deepEqual([made.api, made.year, made.odd, made.twin, made.twin2], ['api-2', '2027-2', 'x', 'bavaria', 'bavaria-2']);
});

test('recorded addresses are kept as they are, under any name', () => {
  const frozen = JSON.parse('{"BY":"bayern","__proto__":"kept-one","constructor":"kept-two","gone":"old-place","bad":"Not A Slug"}');
  const made = assign(frozen, ['BY', 'NW', 'constructor', 'bad'], (k) => (k === 'NW' ? 'bayern' : 'fresh'));
  assert.deepEqual(Object.entries(made).sort(), [['BY', 'bayern'], ['NW', 'bayern-2'], ['__proto__', 'kept-one'], ['bad', 'fresh'],
    ['constructor', 'kept-two'], ['gone', 'old-place']]); // a recorded address that is no address is replaced
  assert.equal(JSON.parse(JSON.stringify(made)).__proto__, 'kept-one'); // survives being written out and read back
});

test('settings are understood however they are written', () => {
  for (const s of ['ko-fi.com/name', '//ko-fi.com/name', ' https://ko-fi.com/name ']) assert.equal(webAddress(s), 'https://ko-fi.com/name');
  for (const s of ['name', '@name', ' name ', 'github.com/sponsors/name', 'https://github.com/sponsors/name?o=x', 'https://www.github.com/name/']) assert.equal(githubName(s), 'name');
  for (const s of ['abc-1_2', '<meta name="google-site-verification" content="abc-1_2" />', "<meta content='abc-1_2'>"]) assert.equal(verificationCode(s), 'abc-1_2');
  for (const s of ['example.org', 'https://example.org/', ' HTTPS://Example.org// ']) assert.equal(siteAddress(s), 'https://example.org');
  assert.equal(siteAddress('https://feiertage-übersicht.de/ä b/'), 'https://xn--feiertage-bersicht-v6b.de/%C3%A4%20b');
  for (const s of ['http://', 'https://a b', 'none yet']) assert.equal(siteAddress(s), '', s);
  for (const f of [webAddress, siteAddress, githubName, verificationCode]) for (const s of ['', '  ', undefined, null]) assert.equal(f(s), '');
});

// --- is the sponsors page open? --------------------------------------------------------------------
const answer = (status, path, title) => ({ status, url: `https://github.com${path}`, html: `<!DOCTYPE html><html><head>\n  <title>${title}</title></head><body>Sponsor</body></html>` });
const OPEN = answer(200, '/sponsors/Some-One', 'Sponsor @some-one on GitHub Sponsors · GitHub');
const PROFILE = answer(200, '/some-one', 'some-one (Some Body) · GitHub');
const BUSY = answer(429, '/sponsors/some-one', 'Too many requests · GitHub');

test('a sponsors page is told from everything else that GitHub may answer', () => {
  const cases = [
    [true, OPEN],
    [true, answer(200, '/sponsors/some-one/', 'Become a sponsor to Some Body')],
    [false, PROFILE], // not enrolled, or not approved yet
    [false, answer(200, '/sponsors/some-one', 'some-one (Sponsor Me) · GitHub')],
    [false, answer(200, '/sponsors/some-one', 'Some-One · GitHub')],
    [false, answer(404, '/sponsors/some-one', 'Page not found · GitHub')],
    [null, answer(200, '/login', 'Sign in to GitHub · GitHub')],
    [null, answer(200, '/sponsors/some-one-else', 'Sponsor @some-one-else on GitHub Sponsors · GitHub')],
    [null, answer(200, '/sponsors/some-one', 'Just a moment')],
    [null, answer(200, '/sponsors/some-one', '')],
    [null, answer(403, '/sponsors/some-one', 'Sponsor')],
    [null, BUSY],
    [null, answer(502, '/sponsors/some-one', 'Unicorn! · GitHub')],
  ];
  for (const [expected, a] of cases) assert.equal(readAnswer('some-one', a), expected, `${a.status} ${a.url} ${a.html}`);
});

test('the sponsors page is linked once it opens and stays linked until it is closed for certain', async () => {
  const look = async (before, ...answers) => {
    let asked = 0;
    const get = async (url) => {
      assert.equal(url, 'https://github.com/sponsors/some-one');
      const a = answers[asked++];
      if (!a) throw new TypeError('fetch failed');
      return { status: a.status, url: a.url, text: async () => a.html };
    };
    return [await sponsorsPageOpen('some-one', before, { get, pause: 0 }), asked];
  };
  assert.deepEqual(await look(false, OPEN), [true, 1]);
  assert.deepEqual(await look(true, OPEN), [true, 1]);
  assert.deepEqual(await look(false, PROFILE), [false, 1]);
  assert.deepEqual(await look(false, BUSY, null, OPEN), [true, 3]);
  assert.deepEqual(await look(false, BUSY, PROFILE), [false, 2]);
  assert.deepEqual(await look(true, PROFILE, OPEN), [true, 2]);
  assert.deepEqual(await look(true, PROFILE, PROFILE, PROFILE), [false, 3]);
  assert.deepEqual(await look(true, PROFILE, PROFILE, BUSY), [null, 3]);
  assert.deepEqual(await look(true, BUSY, PROFILE, PROFILE), [null, 3]);
  assert.deepEqual(await look(false), [null, 3]);
});

// --- the data check ------------------------------------------------------------------------------
const good = () => ({
  meta: { holidaysVersion: '0.111', years: [2026, 2027], countries: ['XX'] },
  XX: {
    code: 'XX', regionNames: { A: 'Region <b>A</b>' }, weekend: [5, 6], weekends: { A: { 2026: [4, 5] } }, workdays: { '': ['2026-01-04'] },
    lieu: { '': { 2026: 1 } }, defaultLang: 'xx', nameLangs: ['en'],
    regions: { '': { 2026: [['2026-01-01', 0, { _: 'Ny <script>', en: "New Year's Day" }], ['2026-01-02', 3, { _: 'Day off' }]], 2027: [] }, A: { 2026: [['2026-05-01', 1, { _: 'May' }]] } },
    others: { A: { 2026: [['2026-08-15', { _: 'Assumption' }]] } },
  },
});
const run = (d) => checkData(d.meta, (cc) => d[cc]);

test('the data check accepts what the export writes', () => {
  const d = good();
  assert.equal(run(d).XX, d.XX);
});

test('the data check takes control characters out of names', () => {
  const d = good();
  d.XX.regions[''][2026][0][2].en = 'New\r\nEND:VEVENT\tYear\u0000';
  d.XX.regionNames.A = '\nRegion\u0085A ';
  const c = run(d).XX;
  assert.equal(c.regions[''][2026][0][2].en, 'New END:VEVENT Year');
  assert.equal(c.regionNames.A, 'Region A');
  d.XX.regions[''][2026][1][2]._ = '\n\t';
  assert.throws(() => run(d), /a holiday needs a name/);
});

test('the data check refuses anything that could reach a file name, a tag or a number', () => {
  const bad = {
    'a country code that is a path': (d) => { d.meta.countries = ['../x']; },
    'a lower-case country code': (d) => { d.meta.countries = ['xx']; },
    'a country listed twice': (d) => { d.meta.countries = ['XX', 'XX']; },
    'a file for another country': (d) => { d.XX.code = 'YY'; },
    'a version with markup': (d) => { d.meta.holidaysVersion = '1<b>'; },
    'years that are text': (d) => { d.meta.years = ['2026', '2027']; },
    'years with a gap': (d) => { d.meta.years = [2026, 2028]; },
    'a hundred years': (d) => { d.meta.years = Array.from({ length: 100 }, (_, i) => 2026 + i); },
    'a date with markup': (d) => { d.XX.regions[''][2026][0][0] = '2026-01-01"><script>'; },
    'a month that does not exist': (d) => { d.XX.regions[''][2026][0][0] = '2026-13-01'; },
    'a day that does not exist': (d) => { d.XX.regions[''][2026][1][0] = '2026-02-29'; },
    'the same date twice': (d) => { d.XX.regions[''][2026][1][0] = '2026-01-01'; },
    'a date in another year': (d) => { d.XX.regions[''][2026][0][0] = '2027-01-01'; },
    'a year that is no year': (d) => { d.XX.regions['']['20x6'] = []; },
    'a year that was not asked for': (d) => { d.XX.regions[''][2029] = []; },
    'flags out of range': (d) => { d.XX.regions[''][2026][0][1] = 9; },
    'a name that is no text': (d) => { d.XX.regions[''][2026][0][2] = { _: ['x'] }; },
    'a holiday without a name': (d) => { d.XX.regions[''][2026][0][2] = { en: 'x' }; },
    'a language code with markup': (d) => { d.XX.regions[''][2026][0][2]['"><x'] = 'x'; },
    'a default language with markup': (d) => { d.XX.defaultLang = 'x" onload="'; },
    'a weekend day that is no weekday': (d) => { d.XX.weekend = [7]; },
    'a regional weekend that is text': (d) => { d.XX.weekends.A[2026] = '4,5'; },
    'a worked day that is no date': (d) => { d.XX.workdays[''] = ['soon']; },
    'a negative count': (d) => { d.XX.lieu[''][2026] = -1; },
    'a region code that hides': (d) => { d.XX.regions = JSON.parse('{"":{"2026":[]},"__proto__":{"2026":[]}}'); },
    'a region code that every object knows': (d) => { d.XX.regions.constructor = {}; },
    'thousands of regions': (d) => { d.meta.countries = ['XX', 'XY', 'XZ', 'YA', 'YB', 'YC']; for (const cc of d.meta.countries) d[cc] = { ...d.XX, code: cc, regions: { '': {}, ...Object.fromEntries(Array.from({ length: 399 }, (_, i) => [`R${i}`, {}])) } }; },
    'a region code with a line break': (d) => { d.XX.regions['A\nB'] = {}; },
    'no national holidays': (d) => { delete d.XX.regions['']; },
    'other days in the wrong shape': (d) => { d.XX.others.A[2026] = [['2026-08-15', 0, { _: 'x' }]]; },
    'a region name that is no text': (d) => { d.XX.regionNames.A = { toString: 1 }; },
    'data that is a list': (d) => { d.XX = [d.XX]; },
  };
  for (const [what, spoil] of Object.entries(bad)) {
    const d = good();
    spoil(d);
    assert.throws(() => run(d), /^Error: holiday data: /, what);
  }
});

// --- is anything missing? --------------------------------------------------------------------------
/** Data as complete as it was in December 2026: 246 countries, about 660 regions, 13 or so holidays a year. */
function complete() {
  const years = [2026, 2027, 2028], data = {}, letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
  const codes = [...new Set([...Object.keys(STATES), ...Object.keys(NATIONAL), ...letters.flatMap((a) => letters.map((b) => a + b))])].slice(0, 246);
  codes.forEach((code, i) => {
    const days = [...new Set([...Array.from({ length: 13 }, (_, m) => `${String(m % 12 + 1).padStart(2, '0')}-${m < 12 ? '10' : '20'}`), NATIONAL[code] || '01-10'])].sort();
    const rows = () => Object.fromEntries(years.map((y) => [y, days.map((d) => [`${y}-${d}`, 3, { _: 'Dag', en: 'Day' }])]));
    const regions = Array.from({ length: STATES[code] ?? (i < 34 ? 20 : 0) }, (_, k) => `R${k}`);
    data[code] = { code, weekend: i < 20 ? [4, 5] : [5, 6], others: i < 63 ? { '': { 2026: [] } } : {}, regionNames: Object.fromEntries(regions.map((r) => [r, `Region ${r}`])),
      regions: Object.fromEntries(['', ...regions].map((r) => [r, rows()])) };
  });
  return { years, data };
}

test('complete data passes, and a release that lost something is refused', () => {
  const whole = complete();
  checkCoverage(whole.years, whole.data);
  const each = (d, f) => Object.values(d).forEach(f), national = (c, f) => { for (const [y, rows] of Object.entries(c.regions[''])) c.regions[''][y] = rows.map(f).filter(Boolean); };
  const lost = {
    'countries with holidays': (d) => Object.keys(d).slice(-13).forEach((cc) => delete d[cc]),
    'countries with holidays in every year': (d) => Object.values(d).slice(-30).forEach((c) => { c.regions[''][2028] = []; }),
    'holidays in the year with the fewest': (d) => each(d, (c) => c.regions[''][2027].splice(5, 3)),
    'regions': (d) => Object.values(d).slice(10, 14).forEach((c) => { c.regions = { '': c.regions[''] }; }),
    'regions with a name': (d) => each(d, (c) => { for (const r of Object.keys(c.regionNames)) c.regionNames[r] = r; }),
    'countries with holiday names in English': (d) => each(d, (c) => national(c, ([day, flags, n]) => [day, flags, { _: n._ }])),
    'countries with estimated dates in the last year': (d) => each(d, (c) => national(c, ([day, , n]) => [day, 2, n])),
    'countries with moved holidays or days in lieu': (d) => each(d, (c) => national(c, ([day, , n]) => [day, 1, n])),
    'countries with days off for some people only': (d) => each(d, (c) => { c.others = {}; }),
    'countries with a weekend on Friday': (d) => each(d, (c) => { c.weekend = [5, 6]; }),
    'national days on their date': (d) => ['US', 'GB', 'DE', 'FR'].forEach((cc) => national(d[cc], (h) => (h[0].endsWith(NATIONAL[cc]) && h[0].startsWith('2028') ? null : h))),
    'large countries with holidays in every year': (d) => { delete d.FR; },
    'federal countries with their states': (d) => { d.US.regions = { '': d.US.regions[''] }; },
  };
  for (const [what, lose] of Object.entries(lost)) {
    const { years, data } = complete();
    lose(data);
    assert.throws(() => checkCoverage(years, data), (err) => err.message.startsWith('holiday data: incomplete: ') && err.message.includes(` ${what} (`), what);
  }
});

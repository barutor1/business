import test from 'node:test';
import assert from 'node:assert/strict';
import { slugify, okSlug, assign } from '../src/slugs.mjs';
import { checkData } from '../src/check.mjs';
import { webAddress, githubName, verificationCode } from '../src/config.mjs';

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
  for (const f of [webAddress, githubName, verificationCode]) for (const s of ['', '  ', undefined, null]) assert.equal(f(s), '');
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
    'a date that does not exist': (d) => { d.XX.regions[''][2026][0][0] = '2026-13-01'; },
    'a date in another year': (d) => { d.XX.regions[''][2026][0][0] = '2027-01-01'; },
    'a year that is no year': (d) => { d.XX.regions['']['20x6'] = []; },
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

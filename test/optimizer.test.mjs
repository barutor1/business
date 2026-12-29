import test from 'node:test';
import assert from 'node:assert/strict';
import { toDay, fromDay, dow } from '../src/lib/dates.mjs';
import { makeCalendar, candidates, optimize, longWeekends, bridges, workingDays } from '../src/lib/optimizer.mjs';

const BE2027 = ['2027-01-01', '2027-03-28', '2027-03-29', '2027-05-01', '2027-05-06', '2027-05-16', '2027-05-17',
  '2027-07-21', '2027-08-15', '2027-11-01', '2027-11-11', '2027-12-25', '2028-01-01'];
const be = () => makeCalendar(2027, [5, 6], BE2027);

test('date helpers', () => {
  assert.equal(dow(toDay('2027-05-06')), 3); // Ascension Day 2027 is a Thursday
  assert.equal(dow(toDay('2026-12-28')), 0);
  assert.equal(fromDay(toDay('2028-02-29')), '2028-02-29');
  assert.equal(toDay('2027-03-29') - toDay('2027-03-28'), 1); // DST change in Europe
});

test('bridge day after a Thursday holiday', () => {
  const b = bridges(be());
  const ascension = b.find((x) => x.leave.length === 1 && x.leave[0] === '2027-05-07');
  assert.deepEqual({ from: ascension.from, to: ascension.to, len: ascension.len, eff: ascension.eff },
    { from: '2027-05-06', to: '2027-05-09', len: 4, eff: 4 });
  for (const x of b) assert.ok(x.len / x.cost >= 2 && x.cost === x.leave.length);
});

test('long weekends need a weekday holiday and no leave', () => {
  const lw = longWeekends(be());
  assert.ok(lw.some((x) => x.from === '2027-03-27' && x.to === '2027-03-29' && x.len === 3)); // Easter Monday
  assert.ok(!lw.some((x) => x.from === '2027-08-14')); // 15 Aug 2027 is a Sunday: ordinary weekend
});

test('working days add up', () => {
  const m = workingDays(be());
  assert.equal(m.reduce((a, r) => a + r.days, 0), 365);
  for (const r of m) assert.equal(r.days, r.weekend + r.holidays + r.working);
  assert.equal(m[4].holidays, 2); // May: Ascension (Thu) and Whit Monday; 1 May 2027 is a Saturday
});

test('plan respects the allowance and never overlaps', () => {
  for (const budget of [0, 1, 3, 5, 10, 20, 30]) {
    const p = optimize(be(), budget);
    assert.ok(p.used <= budget);
    assert.equal(p.used, p.breaks.reduce((a, x) => a + x.leave.length, 0));
    for (let i = 1; i < p.breaks.length; i++) assert.ok(toDay(p.breaks[i].from) - toDay(p.breaks[i - 1].to) >= 2);
    for (const x of p.breaks) for (const d of x.leave) assert.equal(d.slice(0, 4), '2027');
  }
  assert.equal(optimize(be(), 0).daysOff, 0);
  assert.ok(optimize(be(), 10).daysOff >= optimize(be(), 5).daysOff);
});

// Exhaustive check on small random calendars: the DP must match brute force exactly.
function brute(cal, budget, minLen) {
  const work = [];
  for (let i = cal.lo; i <= cal.hi; i++) if (!cal.off[i]) work.push(i);
  let best = 0;
  const taken = new Uint8Array(cal.n);
  const value = () => {
    let total = 0;
    for (let i = 0; i < cal.n; i++) {
      if (!(cal.off[i] || taken[i])) continue;
      let j = i, leave = 0;
      let gains = 0;
      while (j < cal.n && (cal.off[j] || taken[j])) { leave += taken[j]; gains += cal.gain[j]; j++; }
      if (leave > 0 && gains > 0 && j - i >= minLen) total += j - i;
      i = j;
    }
    return total;
  };
  const rec = (k, left) => {
    best = Math.max(best, value());
    if (!left) return;
    for (let x = k; x < work.length; x++) { taken[work[x]] = 1; rec(x + 1, left - 1); taken[work[x]] = 0; }
  };
  rec(0, budget);
  return best;
}

test('optimizer is optimal (brute force on random 3-week calendars)', () => {
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  for (let round = 0; round < 60; round++) {
    const cal = makeCalendar(2027, [5, 6], []);
    cal.lo = 16 + 3; cal.hi = cal.lo + 20; // shrink "the year" to 3 weeks so brute force is feasible
    for (let i = cal.lo; i <= cal.hi; i++) if (!cal.off[i] && rnd() < 0.15) { cal.off[i] = 1; cal.hol[i] = 1; cal.gain[i] = 1; }
    for (const budget of [1, 2, 3, 4]) for (const minLen of [3, 4, 5]) {
      const got = optimize(cal, budget, { minLen }).daysOff;
      assert.equal(got, brute(cal, budget, minLen), `round ${round} budget ${budget} minLen ${minLen}`);
    }
  }
});

test('candidates are maximal and inside the year', () => {
  const cal = be();
  for (const c of candidates(cal, { maxCost: 5, minLen: 3 })) {
    assert.ok(!cal.off[c.s - 1] && !cal.off[c.e + 1]);
    assert.ok(c.cost >= 1 && c.cost <= 5 && c.len >= 3);
  }
});

test('plans only use breaks that include a public holiday on a working day', () => {
  const holidays = new Set(BE2027), cal = be();
  for (const budget of [5, 15, 25, 40]) {
    for (const b of optimize(cal, budget).breaks) {
      let anchored = false;
      for (let n = toDay(b.from); n <= toDay(b.to); n++) if (holidays.has(fromDay(n)) && dow(n) < 5) anchored = true;
      assert.ok(anchored, `${b.from}..${b.to} has no weekday holiday`);
    }
  }
  assert.equal(optimize(makeCalendar(2027, [5, 6], []), 25).daysOff, 0); // no holidays, nothing to plan around
  assert.equal(optimize(makeCalendar(2027, [5, 6], ['2027-05-01']), 25).daysOff, 0); // a Saturday holiday gains nothing
});

test('a weekend day that is worked is a working day', () => {
  // 1 January 2026 is a Thursday. Friday 2 January is given off and worked back on Sunday 4 January.
  const cal = makeCalendar(2026, [5, 6], ['2026-01-01', '2026-01-02'], ['2026-01-04']);
  const lw = longWeekends(cal).find((x) => x.from === '2026-01-01');
  assert.deepEqual(lw, { from: '2026-01-01', to: '2026-01-03', len: 3 }); // not four days: Sunday is worked
  const january = workingDays(cal)[0];
  assert.deepEqual([january.weekend, january.holidays, january.working], [8, 2, 21]);
  assert.equal(workingDays(makeCalendar(2026, [5, 6], ['2026-01-01', '2026-01-02']))[0].working, 20);
  for (const b of [...bridges(cal), ...optimize(cal, 10).breaks]) { // a break through that Sunday has to pay for it
    if (b.from <= '2026-01-04' && b.to >= '2026-01-04') assert.ok(b.leave.includes('2026-01-04'));
  }
});

test('a break across New Year belongs to the year whose holiday makes it', () => {
  // Friday 31 December 2027 is a day off, Saturday 1 January 2028 a holiday at the weekend.
  const days = ['2027-12-31', '2028-01-01'];
  const of = (year) => longWeekends(makeCalendar(year, [5, 6], days)).filter((x) => x.from === '2027-12-31');
  assert.deepEqual(of(2027), [{ from: '2027-12-31', to: '2028-01-02', len: 3 }]);
  assert.deepEqual(of(2028), []);
});

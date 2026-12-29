// Leave optimizer, shared by the site build (Node) and the page (browser).
//
// Model: a day is "off" (weekend or public holiday) or a working day. A break is a run of
// consecutive days that are off or taken as leave, bounded on both sides by a working day
// that is not taken. Its cost is the leave it needs, its length what you get. Plans only use
// breaks that contain a public holiday on a working day: those are the ones a holiday makes
// cheaper, and without that rule a large allowance is "best" spent on a row of plain Thursday
// to Sunday weekends, which nobody needs a planner for.
import { toDay, fromDay, dow, yearStart, yearEnd } from './dates.mjs';

const PAD = 16; // days kept either side of the year, so breaks can run across New Year

/**
 * @param {number[]} weekend weekday numbers, Monday = 0
 * @param {Iterable<string>} holidays ISO dates
 * @param {Iterable<string>} [workdays] ISO dates of weekend days that are worked (a few countries
 *   move a working day to a Saturday or Sunday to make a long break out of a holiday)
 */
export function makeCalendar(year, weekend, holidays, workdays = []) {
  const first = yearStart(year), last = yearEnd(year);
  const start = first - PAD, n = last - first + 1 + 2 * PAD;
  const off = new Uint8Array(n), hol = new Uint8Array(n), gain = new Uint8Array(n), rest = new Uint8Array(n), wk = new Set(weekend);
  for (let i = 0; i < n; i++) if (wk.has(dow(start + i))) off[i] = rest[i] = 1;
  for (const iso of workdays) {
    const i = toDay(iso) - start;
    if (i >= 0 && i < n) off[i] = rest[i] = 0;
  }
  for (const iso of holidays) {
    const i = toDay(iso) - start;
    if (i < 0 || i >= n) continue;
    if (!off[i]) gain[i] = 1; // a holiday on a working day: a day off that costs no leave
    off[i] = 1; hol[i] = 1;
  }
  // rest: the weekend days that really are free
  return { year, start, n, off, hol, gain, rest, weekend: wk, lo: PAD, hi: PAD + last - first };
}

/**
 * Every break that costs 1..maxCost leave days (all inside the year), lasts at least minLen
 * days and contains a public holiday on a working day.
 */
export function candidates(cal, { maxCost = 10, minLen = 4 } = {}) {
  const { n, off, gain, lo, hi } = cal, out = [];
  for (let s = 1; s < n - 1; s++) {
    if (off[s - 1]) continue; // a break is maximal: it cannot start right after a day off
    let cost = 0, gains = 0;
    for (let e = s; e < n - 1; e++) {
      if (!off[e]) {
        if (e < lo || e > hi || ++cost > maxCost) break;
      }
      gains += gain[e];
      if (cost > 0 && gains > 0 && !off[e + 1] && e - s + 1 >= minLen) out.push({ s, e, cost, len: e - s + 1 });
    }
  }
  return out;
}

// More days off first; then less leave; then fewer, longer breaks.
const score = (c) => c.len * 1e6 - c.cost * 1e3 - 1;

/** Best set of breaks for a leave allowance. Exact: a knapsack over non-touching breaks. */
export function optimize(cal, budget, { minLen = 4, maxCost = 10 } = {}) {
  budget = Math.max(0, Math.min(60, Math.floor(budget) || 0));
  const byEnd = new Map();
  for (const c of candidates(cal, { maxCost: Math.min(budget, maxCost), minLen })) {
    if (!byEnd.has(c.e)) byEnd.set(c.e, []);
    byEnd.get(c.e).push(c);
  }
  const W = budget + 1, n = cal.n;
  const best = new Float64Array((n + 1) * W), pick = new Array((n + 1) * W);
  for (let i = 1; i <= n; i++) { // best[i][b]: days 0..i-1 decided, at most b leave days spent
    const ending = byEnd.get(i - 1);
    for (let b = 0; b <= budget; b++) {
      let v = best[(i - 1) * W + b], p;
      if (ending) for (const c of ending) {
        if (c.cost > b) continue;
        // the day before a break stays a working day, so the previous break ends by c.s - 2
        const w = best[(c.s - 1) * W + b - c.cost] + score(c);
        if (w > v) { v = w; p = c; }
      }
      best[i * W + b] = v; pick[i * W + b] = p;
    }
  }
  const breaks = [];
  for (let i = n, b = budget; i > 0;) {
    const p = pick[i * W + b];
    if (!p) { i--; continue; }
    breaks.push(describe(cal, p));
    b -= p.cost; i = p.s - 1;
  }
  breaks.reverse();
  return {
    breaks,
    used: breaks.reduce((a, x) => a + x.cost, 0),
    daysOff: breaks.reduce((a, x) => a + x.len, 0),
  };
}

function describe(cal, c) {
  const leave = [];
  for (let i = c.s; i <= c.e; i++) if (!cal.off[i]) leave.push(fromDay(cal.start + i));
  return { from: fromDay(cal.start + c.s), to: fromDay(cal.start + c.e), len: c.len, cost: c.cost, leave };
}

/** Maximal runs of days off, as [startIndex, endIndex] pairs. */
function offBlocks(cal) {
  const out = [];
  for (let i = 0; i < cal.n; i++) {
    if (!cal.off[i]) continue;
    let j = i;
    while (j + 1 < cal.n && cal.off[j + 1]) j++;
    out.push([i, j]);
    i = j;
  }
  return out;
}

const touchesYear = (cal, s, e) => e >= cal.lo && s <= cal.hi;
const hasWeekdayHoliday = (cal, s, e) => {
  for (let i = s; i <= e; i++) if (cal.gain[i]) return true;
  return false;
};

/**
 * Breaks of minLen+ days that need no leave and exist because of a public holiday. A break
 * across New Year belongs to the year (or years) whose holiday on a working day makes it.
 */
export function longWeekends(cal, minLen = 3) {
  return offBlocks(cal)
    .filter(([s, e]) => e - s + 1 >= minLen && touchesYear(cal, s, e) && hasWeekdayHoliday(cal, Math.max(s, cal.lo), Math.min(e, cal.hi)))
    .map(([s, e]) => ({ from: fromDay(cal.start + s), to: fromDay(cal.start + e), len: e - s + 1 }));
}

/**
 * Bridge opportunities: for each holiday that falls on a weekday, the most efficient break
 * around it and the longest worthwhile one. `eff` is days off per leave day.
 */
export function bridges(cal, { maxCost = 5, minLen = 4, minEff = 2 } = {}) {
  const cands = candidates(cal, { maxCost, minLen }), seen = new Map();
  for (const [s, e] of offBlocks(cal)) {
    if (!touchesYear(cal, s, e) || !hasWeekdayHoliday(cal, s, e)) continue;
    const around = cands.filter((c) => c.s <= s && c.e >= e && c.len / c.cost >= minEff);
    if (!around.length) continue;
    const efficient = around.reduce((a, c) => (c.len / c.cost > a.len / a.cost || (c.len / c.cost === a.len / a.cost && c.len > a.len) ? c : a));
    const longest = around.reduce((a, c) => (c.len > a.len || (c.len === a.len && c.cost < a.cost) ? c : a));
    for (const c of [efficient, longest]) seen.set(`${c.s}-${c.e}`, c);
  }
  return [...seen.values()].sort((a, b) => a.s - b.s || a.e - b.e)
    .map((c) => ({ ...describe(cal, c), eff: Math.round((c.len / c.cost) * 100) / 100 }));
}

/** Working days per month: [{month, days, weekend, holidays, working}], months 1-12. */
export function workingDays(cal) {
  const months = Array.from({ length: 12 }, (_, m) => ({ month: m + 1, days: 0, weekend: 0, holidays: 0, working: 0 }));
  for (let i = cal.lo; i <= cal.hi; i++) {
    const day = cal.start + i, row = months[+fromDay(day).slice(5, 7) - 1];
    row.days++;
    if (cal.rest[i]) row.weekend++;
    else if (cal.hol[i]) row.holidays++;
    else row.working++;
  }
  return months;
}

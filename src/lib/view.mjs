// Formatting shared by the site build (Node) and the page (browser).
import { toDay } from './dates.mjs';

const ENT = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ENT[c]);

const cache = new Map();
const fmt = (locale, opts) => {
  const key = locale + JSON.stringify(opts);
  if (!cache.has(key)) cache.set(key, new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }));
  return cache.get(key);
};
const at = (iso) => new Date(`${iso}T00:00:00Z`);
const SHORT = { weekday: 'short', day: 'numeric', month: 'short' };

export const fmtDate = (locale, iso, withYear) => fmt(locale, withYear ? { ...SHORT, year: 'numeric' } : SHORT).format(at(iso));
export const fmtLong = (locale, iso) => fmt(locale, { day: 'numeric', month: 'long' }).format(at(iso));
export const fmtWeekday = (locale, iso) => fmt(locale, { weekday: 'long' }).format(at(iso));
export const monthName = (locale, year, month) => fmt(locale, { month: 'long' }).format(new Date(Date.UTC(year, month - 1, 1)));
/** Seven weekday names, Monday first. */
export const weekdayNames = (locale, style = 'long') =>
  Array.from({ length: 7 }, (_, i) => fmt(locale, { weekday: style }).format(new Date(Date.UTC(2024, 0, 1 + i))));

/** "Thu 6 – Sun 9 May"; the year is shown only when the range leaves `year`. */
export function fmtRange(locale, from, to, year) {
  const outside = +from.slice(0, 4) !== year || +to.slice(0, 4) !== year;
  const f = fmt(locale, outside ? { ...SHORT, year: 'numeric' } : SHORT);
  return f.formatRange ? f.formatRange(at(from), at(to)) : `${f.format(at(from))} – ${f.format(at(to))}`; // older browsers
}

/** Leave days as text, with runs of consecutive dates collapsed into ranges. */
export function fmtLeave(locale, leave, year) {
  const runs = [];
  for (const iso of leave) {
    const last = runs[runs.length - 1];
    if (last && toDay(iso) - toDay(last[1]) === 1) last[1] = iso;
    else runs.push([iso, iso]);
  }
  return runs.map(([a, b]) => (a === b ? fmtDate(locale, a) : fmtRange(locale, a, b, year))).join(', ');
}

export const breaksHead = (t) =>
  `<thead><tr><th>${esc(t.col_period)}</th><th class="n">${esc(t.col_daysoff)}</th><th class="n">${esc(t.col_leave)}</th><th>${esc(t.col_takeoff)}</th></tr></thead>`;

/** Table rows for breaks; rows whose efficiency equals `best` get the `bestLabel` tag. */
export const breakRows = (locale, year, breaks, best, bestLabel) => breaks.map((b) =>
  `<tr><td>${esc(fmtRange(locale, b.from, b.to, year))}</td><td class="n">${b.len}</td><td class="n">${b.cost}</td><td>${esc(fmtLeave(locale, b.leave, year))}${
    best && b.eff === best ? ` <span class="tag best">${esc(bestLabel)}</span>` : ''}</td></tr>`).join('');

// Page behaviour: country search, next-holiday line, leave planner and downloads.
// Everything runs in the browser; nothing the visitor enters leaves the page.
import { toDay, fromDay } from './lib/dates.js';
import { makeCalendar, optimize } from './lib/optimizer.js';
import { esc, fmtDate, fmtWeekday, monthName, weekdayNames, breaksHead, breakRows } from './lib/view.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const node = $('#d'), d = node ? JSON.parse(node.textContent) : null;

let strings; // interface texts for this language, fetched on first use
function texts() {
  strings = strings || fetch(new URL(`t/${d.lang}.json`, import.meta.url)).then((r) => {
    if (!r.ok) throw new Error(`texts: ${r.status}`);
    return r.json();
  }).then((all) => {
    for (const key of Object.keys(all)) { // regional wording, e.g. "feriados" instead of "festivos"
      const [base, variant] = key.split('@');
      if (variant && variant === d.v) all[base] = all[key];
    }
    return all;
  }).catch((err) => { strings = undefined; throw err; }); // the next click tries again
  return strings;
}

// Language menu: Escape or a click elsewhere closes it.
const menu = $('details.lang');
if (menu) {
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menu.open) { menu.open = false; $('summary', menu).focus(); } });
  document.addEventListener('click', (e) => { if (menu.open && !menu.contains(e.target)) menu.open = false; });
}

// Home page: filter the country list while typing.
const search = $('#q');
if (search) {
  const fold = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const items = $$('#list li').map((li) => [li, fold(li.textContent)]);
  search.addEventListener('input', () => { const q = fold(search.value.trim()); for (const [li, text] of items) li.hidden = !text.includes(q); });
}

// Country page: which public holiday comes next.
const next = $('#next');
if (next && d?.up) {
  const now = new Date(), pad = (n) => String(n).padStart(2, '0');
  const today = toDay(`${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`);
  const hit = d.up.find(([iso]) => toDay(iso) >= today);
  if (hit) {
    const n = toDay(hit[0]) - today, time = $('time', next);
    $('b', next).textContent = hit[1];
    time.textContent = fmtDate(d.loc, hit[0], true);
    time.dateTime = hit[0];
    $('i', next).textContent = n === 0 ? next.dataset.today : n === 1 ? next.dataset.tomorrow : next.dataset.in.replace('{n}', n);
    next.hidden = false;
  }
}

// Year page: leave planner.
const form = $('#planner');
if (form && d?.h) {
  const out = $('#plan-out'), months = {};
  const cell = (iso) => (months[iso.slice(5, 7)] ||= $$(`#cal table[data-m="${+iso.slice(5, 7)}"] td:not([colspan])`))[+iso.slice(8) - 1];
  const paint = (plan) => {
    for (const td of $$('#cal td.b, #cal td.l')) td.classList.remove('b', 'l');
    for (const b of plan.breaks) {
      for (let n = toDay(b.from); n <= toDay(b.to); n++) { const iso = fromDay(n); if (+iso.slice(0, 4) === d.y) cell(iso)?.classList.add('b'); }
      for (const iso of b.leave) cell(iso)?.classList.add('l');
    }
  };
  const run = async () => {
    const days = Math.max(1, Math.min(40, Math.round(+form.days.value) || 10));
    const min = +form.min.value || 4;
    form.days.value = days;
    try {
      const plan = optimize(makeCalendar(d.y, d.w, [...d.h.map((h) => h[0]), ...d.x], d.k), days, { minLen: min });
      paint(plan);
      history.replaceState(null, '', `?days=${days}&min=${min}#plan`);
      const t = await texts();
      out.innerHTML = plan.breaks.length
        ? `<p class="res">${esc(t.plan_result.replace('{b}', plan.used).replace('{d}', plan.daysOff).replace('{k}', plan.breaks.length))}</p>` +
          `<div class="tbl wide"><table>${breaksHead(t)}<tbody>${breakRows(d.loc, d.y, plan.breaks)}</tbody></table></div>`
        : `<p class="res">${esc(t.plan_none)}</p>`;
    } catch {
      out.innerHTML = `<p class="res">${esc(out.dataset.err)}</p>`; // e.g. the connection dropped
    }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[data-days]');
    if (!a) return;
    e.preventDefault();
    form.days.value = a.dataset.days;
    run();
    $('#plan').scrollIntoView({ behavior: 'smooth' });
  });
  const query = new URLSearchParams(location.search);
  if (query.has('days')) {
    form.days.value = query.get('days');
    if ([...form.min.options].some((o) => o.value === query.get('min'))) form.min.value = query.get('min');
    run();
  }
}

// Year page: downloads, generated in the browser.
function save(name, type, content) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-dl]');
  if (!button || !d?.h) return;
  const kind = button.dataset.dl, name = `${d.id.toLowerCase()}-${d.y}`;
  const holidays = d.h.map(([date, title]) => ({ date, name: title }));
  const note = $('#dl-msg');
  if (note) note.textContent = '';
  if (kind === 'print') { // the calendar, the holiday list and the plan, not the whole page
    const root = document.documentElement;
    root.classList.add('print-cal');
    addEventListener('afterprint', () => root.classList.remove('print-cal'), { once: true });
    window.print();
    return;
  }
  try {
    if (kind === 'ics') {
      const { buildIcs } = await import('./lib/ics.js');
      save(`holidays-${name}.ics`, 'text/calendar', buildIcs({ name: `${d.title} ${d.y}`, id: d.id, year: d.y, holidays }));
    } else if (kind === 'csv') {
      // a leading = + - or @ would be run as a formula by spreadsheet programs
      const t = await texts(), q = (s) => `"${String(s).replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`;
      const rows = [[t.col_date, t.col_day, t.col_holiday].map(q).join(','), ...holidays.map((h) => [h.date, q(fmtWeekday(d.loc, h.date)), q(h.name)].join(','))];
      save(`holidays-${name}.csv`, 'text/csv', `\ufeff${rows.join('\r\n')}\r\n`);
    } else if (kind === 'xlsx') {
      const [{ buildPlanner }, t] = await Promise.all([import('./lib/xlsx.js'), texts()]);
      save(`leave-planner-${name}.xlsx`, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buildPlanner({
        year: d.y, title: d.title, weekend: d.w, holidays, t, workdays: d.k,
        months: Array.from({ length: 12 }, (_, m) => monthName(d.loc, d.y, m + 1)), weekdays: weekdayNames(d.loc),
      }));
    }
  } catch {
    if (note) note.textContent = $('#plan-out')?.dataset.err || '';
  }
});

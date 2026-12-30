// Page addresses. An address never changes once it exists: data/slugs.json records every one
// handed out so far, and only a place that is new gets a fresh one.

const FOLD = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' };

export function slugify(text, lang) {
  let s = String(text).toLowerCase();
  if (lang === 'de') s = s.replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue');
  s = s.replace(/[ßæœøłđðþı]/g, (c) => FOLD[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

export const RESERVED = new Set(['about', 'api', 'assets', 'ics']);

/** The same rule as well_formed() in build/record.py. */
export const okSlug = (s) => typeof s === 'string' && s.length < 80 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s)
  && !RESERVED.has(s) && !/^\d{4}$/.test(s);

const fit = (s) => slugify(s ?? '').slice(0, 60).replace(/-+$/, ''); // a very long name still gets a usable address

/**
 * Keeps every recorded address and gives each new place a free one.
 * frozen: { place: slug } as recorded; keys: the places that exist now; fresh(key, used): a proposal.
 */
export function assign(frozen, keys, fresh) {
  const kept = Object.create(null), used = new Set(); // no inherited names: a place may be called anything
  for (const [k, s] of Object.entries(frozen && typeof frozen === 'object' ? frozen : {})) {
    if (okSlug(s) && !used.has(s)) { kept[k] = s; used.add(s); }
  }
  for (const k of keys) {
    if (kept[k]) continue;
    const base = fit(fresh(k, used)) || 'x';
    let s = base;
    for (let n = 2; !okSlug(s) || used.has(s); n++) s = `${base}-${n}`;
    kept[k] = s; used.add(s);
  }
  return kept;
}

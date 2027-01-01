// Calendar-day arithmetic on whole UTC days, so no timezone or DST can shift a date.
// A "day number" is the count of days since 1970-01-01.
const MS = 86400000;

export const toDay = (iso) => Math.round(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / MS);
export const fromDay = (n) => new Date(n * MS).toISOString().slice(0, 10);
/** Day of week, Monday = 0 … Sunday = 6 (the convention python-holidays uses for weekends). */
export const dow = (n) => (((n + 3) % 7) + 7) % 7;
export const yearStart = (year) => toDay(`${year}-01-01`);
export const yearEnd = (year) => toDay(`${year}-12-31`);
export const daysInMonth = (year, month) => new Date(Date.UTC(year, month, 0)).getUTCDate(); // month 1-12

// Minimal RFC 5545 writer for all-day events. Output is deterministic (no build timestamps).
import { toDay, fromDay } from './dates.mjs';

const esc = (s) => String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r\n?|\n/g, '\\n');
const compact = (iso) => iso.replace(/-/g, '');

/** Fold a content line to 75 octets, never splitting a UTF-8 character. */
function fold(line) {
  const bytes = new TextEncoder().encode(line);
  if (bytes.length <= 75) return line;
  const parts = [], dec = new TextDecoder();
  let start = 0, limit = 75;
  while (start < bytes.length) {
    let end = Math.min(start + limit, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--;
    parts.push(dec.decode(bytes.subarray(start, end)));
    start = end; limit = 74; // continuation lines start with a space
  }
  return parts.join('\r\n ');
}

/** @param {{name:string, id:string, year:number, holidays:{date:string,name:string}[]}} cal */
export function buildIcs({ name, id, year, holidays }) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Long Weekend Atlas//Public holidays//EN',
    'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(name)}`];
  for (const h of holidays) {
    lines.push('BEGIN:VEVENT', `UID:${compact(h.date)}-${id}@long-weekend-atlas`, `DTSTAMP:${year}0101T000000Z`,
      `DTSTART;VALUE=DATE:${compact(h.date)}`, `DTEND;VALUE=DATE:${compact(fromDay(toDay(h.date) + 1))}`,
      `SUMMARY:${esc(h.name)}`, 'TRANSP:TRANSPARENT', 'CATEGORIES:Holiday', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

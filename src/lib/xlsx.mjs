// Dependency-free .xlsx writer for the leave planner (runs in the browser and in Node).
// An .xlsx file is a ZIP of XML parts; entries are stored uncompressed to keep this tiny.
import { toDay, dow, daysInMonth } from './dates.mjs';

// Characters XML 1.0 does not allow would make the whole sheet unreadable, so they are dropped.
const x = (s) => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (n) => { let s = ''; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
const ref = (c, r) => col(c) + r;
const str = (c, r, text, s = 0) => `<c r="${ref(c, r)}" t="inlineStr" s="${s}"><is><t>${x(text)}</t></is></c>`;
const num = (c, r, v, s = 0) => `<c r="${ref(c, r)}" s="${s}"><v>${v}</v></c>`;
const blank = (c, r, s) => `<c r="${ref(c, r)}" s="${s}"/>`;
const formula = (c, r, f, s = 0) => `<c r="${ref(c, r)}" s="${s}"><f>${x(f)}</f></c>`;
const row = (r, cells, height) => `<row r="${r}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;
const serial = (iso) => toDay(iso) + 25569; // Excel day number
/** Sheet names Excel accepts: no reserved characters, no apostrophe at the ends, at most 31 characters, each one used once. */
function sheetNames(labels) {
  const used = new Set();
  return labels.map((label, i) => {
    let s = String(label).replace(/[\u0000-\u001F\[\]:*?\/\\]/g, ' ').replace(/^['\s]+|['\s]+$/g, '').slice(0, 31);
    if (!s || s.toLowerCase() === 'history' || used.has(s.toLowerCase())) s = `${s.slice(0, 28)} ${i + 1}`.trim();
    used.add(s.toLowerCase());
    return s;
  });
}

// Cell styles (indexes into cellXfs below).
const S = { plain: 0, bold: 1, head: 2, cell: 3, weekend: 4, holiday: 5, none: 6, date: 7, title: 8, name: 9, note: 10 };

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="5"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font><font><b/><sz val="16"/><name val="Calibri"/></font><font><sz val="9"/><color rgb="FF5B6770"/><name val="Calibri"/></font></fonts>
<fills count="6"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE9EDF2"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF7C5C0"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FF24445C"/><bgColor indexed="64"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFBFC6CE"/><bgColor indexed="64"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFB8C0CC"/></left><right style="thin"><color rgb="FFB8C0CC"/></right><top style="thin"><color rgb="FFB8C0CC"/></top><bottom style="thin"><color rgb="FFB8C0CC"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="11">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="2" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="3" borderId="1" xfId="0" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1" applyAlignment="1"><alignment horizontal="left"/></xf>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
<dxfs count="2"><dxf><font><color rgb="FF0B5D1E"/></font><fill><patternFill><bgColor rgb="FF9FE3A8"/></patternFill></fill></dxf><dxf><font><color rgb="FF0B5D1E"/></font><fill><patternFill><bgColor rgb="FFD9F4DC"/></patternFill></fill></dxf></dxfs>
</styleSheet>`;

const sheet = ({ rows, cols, merges = [], extra = '', freeze = '', landscape = true, selected = false, fit = true }) =>
  `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fit ? '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' : ''}
<sheetViews><sheetView workbookViewId="0"${selected ? ' tabSelected="1"' : ''}>${freeze}</sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="15"/>
<cols>${cols.map(([a, b, w]) => `<col min="${a}" max="${b}" width="${w}" customWidth="1"/>`).join('')}</cols>
<sheetData>${rows.join('')}</sheetData>
${merges.length ? `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}${extra}
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>
<pageSetup orientation="${landscape ? 'landscape' : 'portrait'}"${fit ? ' fitToWidth="1" fitToHeight="0"' : ''}/>
</worksheet>`;

/**
 * @param {{year:number, title:string, weekend:number[], holidays:{date:string,name:string}[],
 *   months:string[], weekdays:string[], t:Record<string,string>, people?:number, workdays?:string[]}} p
 *   months: 12 names; weekdays: 7 names, Monday first; t: labels (xl_* keys);
 *   workdays: weekend days that are worked.
 * @returns {Uint8Array} the .xlsx file
 */
export function buildPlanner({ year, title, weekend, holidays, months, weekdays, t, people = 20, workdays = [] }) {
  const wk = new Set(weekend), worked = new Set(workdays), hol = new Map(holidays.map((h) => [h.date, h.name]));
  const iso = (m, d) => `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const kind = (m, d) => (hol.has(iso(m, d)) ? S.holiday : wk.has(dow(toDay(iso(m, d)))) && !worked.has(iso(m, d)) ? S.weekend : S.cell);

  // Sheet 1: year at a glance, months down, days 1-31 across.
  const year1 = [row(1, [str(1, 1, title, S.title)], 24),
    row(3, [str(1, 3, String(year), S.head), ...Array.from({ length: 31 }, (_, i) => num(i + 2, 3, i + 1, S.head))])];
  for (let m = 1; m <= 12; m++) {
    const last = daysInMonth(year, m);
    year1.push(row(m + 3, [str(1, m + 3, months[m - 1], S.name),
      ...Array.from({ length: 31 }, (_, i) => blank(i + 2, m + 3, i < last ? kind(m, i + 1) : S.none))], 22));
  }
  year1.push(row(17, [blank(2, 17, S.holiday), str(3, 17, t.legend_holiday), blank(10, 17, S.weekend), str(11, 17, t.legend_weekend)]));

  // Sheet 2: team planner, one row per person, one column per day of the year.
  const FIRST = 5, TOP = 5; // first day column (E), first person row
  const teamHead = [[], [], []], merges = [], dayStyle = [];
  let c = FIRST;
  for (let m = 1; m <= 12; m++) {
    const last = daysInMonth(year, m);
    merges.push(`${ref(c, 2)}:${ref(c + last - 1, 2)}`);
    for (let d = 1; d <= last; d++, c++) {
      teamHead[0].push(d === 1 ? str(c, 2, months[m - 1], S.head) : blank(c, 2, S.head));
      teamHead[1].push(num(c, 3, d, S.head));
      teamHead[2].push(str(c, 4, weekdays[dow(toDay(iso(m, d)))].slice(0, 1).toUpperCase(), kind(m, d)));
      dayStyle.push(kind(m, d));
    }
  }
  const lastCol = c - 1, span = (r) => `${ref(FIRST, r)}:${ref(lastCol, r)}`;
  const team = [row(1, [str(1, 1, `${t.xl_team} ${year}${t.colon || ':'} ${title}`, S.title)], 24),
    row(2, teamHead[0]), row(3, teamHead[1]),
    row(4, [str(1, 4, t.xl_name, S.head), str(2, 4, t.xl_allow, S.head), str(3, 4, t.xl_taken, S.head), str(4, 4, t.xl_left, S.head), ...teamHead[2]])];
  for (let p = 0; p < people; p++) {
    const r = TOP + p;
    team.push(row(r, [str(1, r, t.xl_person.replace('{n}', p + 1), S.name), blank(2, r, S.cell),
      formula(3, r, `COUNTIF(${span(r)},"V")+0.5*COUNTIF(${span(r)},"H")`, S.cell),
      formula(4, r, `IF(${ref(2, r)}="","",${ref(2, r)}-${ref(3, r)})`, S.cell),
      ...dayStyle.map((s, i) => blank(FIRST + i, r, s))]));
  }
  team.push(row(TOP + people + 1, [str(1, TOP + people + 1, t.xl_legend, S.note)]));
  const area = `${ref(FIRST, TOP)}:${ref(lastCol, TOP + people - 1)}`;
  const rules = `<conditionalFormatting sqref="${area}"><cfRule type="cellIs" dxfId="0" priority="1" operator="equal"><formula>"V"</formula></cfRule><cfRule type="cellIs" dxfId="1" priority="2" operator="equal"><formula>"H"</formula></cfRule></conditionalFormatting>`;

  // Sheet 3: the holiday list as real dates.
  const list = [row(1, [str(1, 1, `${t.xl_holidays} ${year}${t.colon || ':'} ${title}`, S.title)], 24),
    row(3, [str(1, 3, t.col_date, S.head), str(2, 3, t.col_day, S.head), str(3, 3, t.col_holiday, S.head)]),
    ...holidays.map((h, i) => row(i + 4, [num(1, i + 4, serial(h.date), S.date), str(2, i + 4, weekdays[dow(toDay(h.date))]), str(3, i + 4, h.name)]))];

  const names = sheetNames([t.xl_year, t.xl_team, t.xl_holidays]);
  const parts = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${[1, 2, 3].map((i) => `<Override PartName="/xl/worksheets/sheet${i}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${[1, 2, 3].map((i) => `<Relationship Id="rId${i}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i}.xml"/>`).join('')}<Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    'xl/worksheets/sheet1.xml': sheet({ rows: year1, cols: [[1, 1, 16], [2, 32, 4.2]], selected: true }),
    'xl/worksheets/sheet2.xml': sheet({ rows: team, cols: [[1, 1, 20], [2, 4, 15], [FIRST, lastCol, 3.2]], merges, extra: rules, fit: false, // a year of columns: for the screen
      freeze: `<pane xSplit="4" ySplit="4" topLeftCell="E5" activePane="bottomRight" state="frozen"/>` }),
    'xl/worksheets/sheet3.xml': sheet({ rows: list, cols: [[1, 1, 14], [2, 2, 16], [3, 3, 52]], landscape: false }),
  };
  return zip(parts);
}

// --- ZIP (stored, no compression) ---------------------------------------------------------
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(bytes) { let c = 0xffffffff; for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

export function zip(parts) {
  const enc = new TextEncoder(), files = Object.entries(parts).map(([name, text]) => ({ name: enc.encode(name), data: enc.encode(text) }));
  const chunks = [], central = [];
  let offset = 0;
  const header = (sig, f, crc, extra) => {
    const b = new DataView(new ArrayBuffer(extra ? 46 : 30));
    let p = 0;
    const u16 = (v) => { b.setUint16(p, v, true); p += 2; }, u32 = (v) => { b.setUint32(p, v, true); p += 4; };
    u32(sig); if (extra) u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0x0021); // UTF-8 names, stored, 1980-01-01
    u32(crc); u32(f.data.length); u32(f.data.length); u16(f.name.length); u16(0);
    if (extra) { u16(0); u16(0); u16(0); u32(0); u32(extra.offset); }
    return new Uint8Array(b.buffer);
  };
  for (const f of files) {
    const crc = crc32(f.data), local = header(0x04034b50, f, crc);
    central.push(header(0x02014b50, f, crc, { offset }), f.name);
    chunks.push(local, f.name, f.data);
    offset += local.length + f.name.length + f.data.length;
  }
  const size = central.reduce((a, cc) => a + cc.length, 0), end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, size, true); end.setUint32(16, offset, true);
  const all = [...chunks, ...central, new Uint8Array(end.buffer)], out = new Uint8Array(all.reduce((a, cc) => a + cc.length, 0));
  let at = 0;
  for (const cc of all) { out.set(cc, at); at += cc.length; }
  return out;
}

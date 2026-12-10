// Monthly report downloads: PDF (pdfkit), Word (.docx) and Excel (.xlsx).
// All three show the same content as the Monthly reports page: totals, breakdowns,
// every blotter entry of the month, and signature lines for the secretary and captain.
import path from 'node:path';
import fs from 'node:fs';
import PDFDocument from 'pdfkit';
import { getDb } from '../db/index.js';
import { BARANGAY, ROOT } from '../config.js';
import { getMonthlySummary } from './reportService.js';
import { buildDocx, buildXlsx, para, table, XL } from '../utils/office.js';

const LOGO = path.join(ROOT, 'public', 'img', 'alisto', 'logo-clean.png');
const NAVY = '#03204C';
const GOLD = '#D4AF37';
const INK = '#16202e';
const MUTED = '#5b6573';
const LINE = '#d9d2bf';
const CREAM = '#f8f4ea';

/** Names for the signature lines: the first active secretary and captain. */
function signatories() {
  const db = getDb();
  const first = (role) => db.prepare(`SELECT full_name FROM users WHERE role = ? AND status = 'active' ORDER BY id LIMIT 1`).get(role)?.full_name ?? '';
  return { secretary: first('secretary'), captain: first('captain') };
}

/** The numbers every format shows, as label/value/note rows. */
function keyFigures(s) {
  const t = s.totals;
  const change = t.changeFromPreviousMonth === null ? 'No cases last month' : `${t.changeFromPreviousMonth > 0 ? '+' : ''}${t.changeFromPreviousMonth}% vs. last month (${t.previousMonthIncidents})`;
  return [
    { label: 'Total incidents', value: t.incidents, note: change },
    { label: 'Still open', value: t.open, note: 'Filed or under mediation' },
    { label: 'Settled', value: t.settled, note: `${t.settlementRate}% of this month's cases` },
    { label: 'Endorsed to police', value: t.endorsed, note: '' },
    { label: 'Dismissed', value: t.dismissed, note: '' },
    { label: 'Certificates to file action', value: t.cfaIssued ?? 0, note: 'Lupon could not settle' },
    { label: 'Patrol shifts completed', value: `${s.patrols.completed} of ${s.patrols.shifts}`, note: `${s.patrols.cancelled} cancelled` },
    { label: 'Patrol hours logged', value: s.patrols.hours, note: `${s.patrols.logEntries} log entries` },
  ];
}

const headerLines = () => [
  'Republic of the Philippines',
  `Province of ${BARANGAY.province} · Municipality of ${BARANGAY.municipality}`,
];
const fileBase = (month) => `monthly-report-${BARANGAY.name.toLowerCase()}-${month}`;

// ------------------------------------------------------------------ PDF ----

/** Stream a printable monthly PDF report to a writable stream (the HTTP response). */
export function writeMonthlyPdf(month, stream) {
  const s = getMonthlySummary(month);
  const people = signatories();
  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true, info: { Title: `Monthly Incident Summary ${s.monthLabel}`, Author: `Barangay ${BARANGAY.name}` } });
  doc.pipe(stream);
  const L = 40;
  const W = doc.page.width - 80;
  const bottom = () => doc.page.height - 56;

  // ---- Letterhead
  if (fs.existsSync(LOGO)) doc.image(LOGO, L, 34, { height: 58 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(headerLines()[0], L, 38, { width: W, align: 'center' });
  doc.text(headerLines()[1], { width: W, align: 'center' });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(`BARANGAY ${BARANGAY.name.toUpperCase()}`, { width: W, align: 'center' });
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text('Barangay Peacekeeping Action Team (Tanod)', { width: W, align: 'center' });
  doc.moveTo(L, 104).lineTo(L + W, 104).lineWidth(2).strokeColor(GOLD).stroke();

  // ---- Title band
  doc.rect(L, 116, W, 46).fill(NAVY);
  doc.fillColor(GOLD).font('Helvetica-Bold').fontSize(8).text('MONTHLY INCIDENT SUMMARY', L + 14, 125, { characterSpacing: 1.2 });
  doc.fillColor('#ffffff').fontSize(17).text(s.monthLabel, L + 14, 137);
  doc.fillColor('#c9d4e5').font('Helvetica').fontSize(8).text(`Generated ${s.generatedAt} (Philippine time)`, L, 140, { width: W - 14, align: 'right' });

  // ---- Key figure boxes (first four), then a line with the rest
  const figures = keyFigures(s);
  const boxW = (W - 3 * 10) / 4;
  [figures[0], figures[1], figures[2], figures[7]].forEach((f, i) => {
    const x = L + i * (boxW + 10);
    doc.roundedRect(x, 174, boxW, 66, 6).fillAndStroke(CREAM, LINE);
    doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(f.label, x + 10, 182, { width: boxW - 20 });
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(20).text(String(f.value), x + 10, 194, { width: boxW - 20 });
    doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(f.note, x + 10, 220, { width: boxW - 20, height: 18, ellipsis: true });
  });
  doc.fillColor(INK).font('Helvetica').fontSize(8.5);
  const extra = [figures[3], figures[4], figures[5], figures[6]].map((f) => `${f.label}: ${f.value}`).join('     ·     ');
  doc.text(extra, L, 250, { width: W, align: 'center' });

  // ---- Breakdown tables side by side
  const breakdown = (title, rows, x, y, w) => {
    doc.rect(x, y, w, 18).fill(NAVY);
    doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(8.5).text(title, x + 8, y + 5, { width: w - 16 });
    const max = Math.max(1, ...rows.map((r) => r.count));
    let cy = y + 18;
    if (rows.length === 0) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text('None recorded.', x + 8, cy + 5);
      return cy + 18;
    }
    rows.forEach((r, i) => {
      if (i % 2 === 0) doc.rect(x, cy, w, 17).fill('#fbf8f1');
      doc.fillColor(INK).font('Helvetica').fontSize(7.8).text(r.label, x + 8, cy + 5, { width: w - 70, height: 10, ellipsis: true });
      doc.rect(x + w - 58, cy + 6, 34 * (r.count / max), 5).fill(r.count ? GOLD : LINE);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8).text(String(r.count), x + w - 22, cy + 4.5, { width: 14, align: 'right' });
      cy += 17;
    });
    doc.rect(x, y, w, cy - y).lineWidth(0.6).strokeColor(LINE).stroke();
    return cy;
  };
  const top = 272;
  const colW = [190, 150, W - 190 - 150 - 20];
  const endY = Math.max(
    breakdown('By category', s.byCategory.map((c) => ({ label: c.label, count: c.count })), L, top, colW[0]),
    breakdown('By purok', s.byPurok.map((p) => ({ label: p.name, count: p.count })), L + colW[0] + 10, top, colW[1]),
    breakdown('By status', s.byStatus.map((x) => ({ label: x.label, count: x.count })), L + colW[0] + colW[1] + 20, top, colW[2]),
  );

  // ---- Blotter entries table
  const cols = [
    { key: 'blotter_no', label: 'Blotter no.', w: 92 },
    { key: 'incident_at', label: 'Date and time', w: 66 },
    { key: 'category_label', label: 'Category', w: 84 },
    { key: 'title', label: 'Incident', w: 138 },
    { key: 'purok_name', label: 'Purok', w: 72 },
    { key: 'status_label', label: 'Status', w: W - 92 - 66 - 84 - 138 - 72 },
  ];
  let y = endY + 18;
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(`Blotter entries (${s.incidents.length})`, L, y);
  y += 16;
  const head = () => {
    doc.rect(L, y, W, 17).fill(NAVY);
    let x = L;
    for (const c of cols) {
      doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(7.5).text(c.label, x + 5, y + 5, { width: c.w - 10 });
      x += c.w;
    }
    y += 17;
  };
  head();
  if (s.incidents.length === 0) {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text('No blotter entries this month.', L + 6, y + 6);
    y += 22;
  }
  s.incidents.forEach((row, i) => {
    doc.font('Helvetica').fontSize(7.5);
    const h = Math.max(16, ...cols.map((c) => doc.heightOfString(String(row[c.key] ?? ''), { width: c.w - 10 }) + 8));
    if (y + h > bottom()) {
      doc.addPage();
      y = 40;
      head();
    }
    if (i % 2 === 0) doc.rect(L, y, W, h).fill('#fbf8f1');
    let x = L;
    for (const c of cols) {
      doc.fillColor(c.key === 'blotter_no' ? NAVY : INK).font(c.key === 'blotter_no' ? 'Helvetica-Bold' : 'Helvetica').fontSize(7.5).text(String(row[c.key] ?? ''), x + 5, y + 4, { width: c.w - 10 });
      x += c.w;
    }
    doc.moveTo(L, y + h).lineTo(L + W, y + h).lineWidth(0.4).strokeColor(LINE).stroke();
    y += h;
  });

  // ---- Signatures
  if (y + 100 > bottom()) {
    doc.addPage();
    y = 40;
  }
  y += 40;
  const sign = (label, name, role, x) => {
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(label, x, y);
    doc.moveTo(x, y + 38).lineTo(x + 200, y + 38).lineWidth(0.8).strokeColor(INK).stroke();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(name.toUpperCase(), x, y + 42, { width: 200, align: 'center' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(role, x, y + 55, { width: 200, align: 'center' });
  };
  sign('Prepared by:', people.secretary, 'Barangay Secretary', L);
  sign('Noted by:', people.captain, 'Punong Barangay', L + W - 200);

  // ---- Footer on every page
  const range = doc.bufferedPageRange();
  for (let p = range.start; p < range.start + range.count; p++) {
    doc.switchToPage(p);
    const saved = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    const fy = doc.page.height - 32;
    doc.moveTo(L, fy - 6).lineTo(L + W, fy - 6).lineWidth(0.5).strokeColor(LINE).stroke();
    doc.fillColor(MUTED).font('Helvetica').fontSize(7.5).text(`ALISTO · Barangay ${BARANGAY.name} monthly incident summary · ${s.monthLabel}`, L, fy, { width: W / 2, lineBreak: false });
    doc.text(`Page ${p - range.start + 1} of ${range.count}`, L + W / 2, fy, { width: W / 2, align: 'right', lineBreak: false });
    doc.page.margins.bottom = saved;
  }
  doc.end();
  return s;
}

// ---------------------------------------------------------------- Excel ----

export function buildMonthlyXlsx(month) {
  const s = getMonthlySummary(month);
  const people = signatories();
  const title = `Barangay ${BARANGAY.name} · Monthly incident summary · ${s.monthLabel}`;

  const summaryRows = [
    { cells: [title], style: XL.title, height: 22 },
    { cells: [`${headerLines()[1]}. Generated ${s.generatedAt} (Philippine time).`], style: XL.subtitle },
    { cells: [] },
    { cells: ['Figure', 'Value', 'Note'], style: XL.header, height: 18 },
    ...keyFigures(s).map((f) => ({ cells: [f.label, f.value, f.note], style: [XL.label, XL.number, XL.cell] })),
    { cells: [] },
    { cells: ['Prepared by', people.secretary, 'Barangay Secretary'], style: [XL.label, XL.cell, XL.cell] },
    { cells: ['Noted by', people.captain, 'Punong Barangay'], style: [XL.label, XL.cell, XL.cell] },
  ];
  const listSheet = (name, header, rows) => ({
    name,
    widths: [34, 10],
    freezeRow: 3,
    rows: [{ cells: [`${name} · ${s.monthLabel}`], style: XL.title, height: 22 }, { cells: [] }, { cells: header, style: XL.header }, ...rows.map((r) => ({ cells: [r[0], r[1]], style: [XL.cell, XL.number] }))],
  });
  const entryCols = [
    ['Blotter no.', 'blotter_no', 22],
    ['Date and time', 'incident_at', 17],
    ['Category', 'category_label', 24],
    ['Incident', 'title', 44],
    ['Purok', 'purok_name', 22],
    ['Location', 'location_detail', 30],
    ['Complainant', 'complainant_name', 24],
    ['Status', 'status_label', 16],
    ['Recorded by', 'recorded_by_name', 24],
  ];
  return {
    fileName: `${fileBase(month)}.xlsx`,
    buffer: buildXlsx([
      { name: 'Summary', widths: [28, 18, 36], rows: summaryRows, merges: ['A1:C1', 'A2:C2'] },
      {
        name: 'Blotter entries',
        widths: entryCols.map((c) => c[2]),
        freezeRow: 3,
        merges: ['A1:I1'],
        rows: [
          { cells: [`Blotter entries · ${s.monthLabel} (${s.incidents.length})`], style: XL.title, height: 22 },
          { cells: [] },
          { cells: entryCols.map((c) => c[0]), style: XL.header, height: 18 },
          ...s.incidents.map((i) => ({ cells: entryCols.map((c) => i[c[1]] ?? '') })),
        ],
      },
      listSheet('By category', ['Category', 'Cases'], s.byCategory.map((c) => [c.label, c.count])),
      listSheet('By purok', ['Purok', 'Cases'], s.byPurok.map((p) => [p.name, p.count])),
      listSheet('By status', ['Status', 'Cases'], s.byStatus.map((x) => [x.label, x.count])),
    ]),
  };
}

// ----------------------------------------------------------------- Word ----

export function buildMonthlyDocx(month) {
  const s = getMonthlySummary(month);
  const people = signatories();
  const NAVY_HEX = '03204C';
  const heading = (text) => para(text, { bold: true, size: 12, color: NAVY_HEX, before: 12, after: 4, keepNext: true });

  const body = [
    para(headerLines()[0], { align: 'center', size: 9, color: '5B6573', after: 0 }),
    para(headerLines()[1], { align: 'center', size: 9, color: '5B6573', after: 2 }),
    para(`BARANGAY ${BARANGAY.name.toUpperCase()}`, { align: 'center', bold: true, size: 15, color: NAVY_HEX, after: 0 }),
    para('Barangay Peacekeeping Action Team (Tanod)', { align: 'center', size: 10, after: 6, rule: true }),
    para('MONTHLY INCIDENT SUMMARY', { bold: true, size: 9, color: 'B8962E', before: 8, after: 0, caps: true }),
    para(s.monthLabel, { bold: true, size: 20, color: NAVY_HEX, after: 0 }),
    para(`Generated ${s.generatedAt} (Philippine time)`, { size: 9, color: '5B6573', after: 8 }),

    heading('Key figures'),
    table([['Figure', 'Value', 'Note'], ...keyFigures(s).map((f) => [f.label, String(f.value), f.note])], { widths: [3300, 1700, 4700], align: ['left', 'right', 'left'] }),

    heading('By category'),
    table([['Category', 'Cases'], ...(s.byCategory.length ? s.byCategory.map((c) => [c.label, String(c.count)]) : [['None recorded', '0']])], { widths: [7700, 2000], align: ['left', 'right'] }),
    heading('By purok'),
    table([['Purok', 'Cases'], ...s.byPurok.map((p) => [p.name, String(p.count)])], { widths: [7700, 2000], align: ['left', 'right'] }),
    heading('By status'),
    table([['Status', 'Cases'], ...s.byStatus.map((x) => [x.label, String(x.count)])], { widths: [7700, 2000], align: ['left', 'right'] }),

    heading(`Blotter entries (${s.incidents.length})`),
    s.incidents.length
      ? table(
          [['Blotter no.', 'Date and time', 'Category', 'Incident', 'Purok', 'Status'], ...s.incidents.map((i) => [i.blotter_no, i.incident_at, i.category_label, i.title, i.purok_name, i.status_label])],
          { widths: [1750, 1250, 1600, 2600, 1350, 1150], size: 8 },
        )
      : para('No blotter entries this month.', { italic: true, color: '5B6573' }),

    para('', { after: 28 }),
    table(
      [
        ['Prepared by:', 'Noted by:'],
        ['\n\n______________________________', '\n\n______________________________'],
        [people.secretary.toUpperCase(), people.captain.toUpperCase()],
        ['Barangay Secretary', 'Punong Barangay'],
      ],
      { widths: [4850, 4850], header: false, borders: false, size: 9.5 },
    ),
  ].join('');

  return {
    fileName: `${fileBase(month)}.docx`,
    buffer: buildDocx(body, { title: `Monthly Incident Summary ${s.monthLabel}`, footer: `ALISTO · Barangay ${BARANGAY.name} monthly incident summary · ${s.monthLabel}` }),
  };
}

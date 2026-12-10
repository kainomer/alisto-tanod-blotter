// Printable case documents (PDF, A4) for a blotter entry:
//   - Certified true copy of the blotter entry (most common request from residents)
//   - Summons (patawag) for a Lupon hearing
//   - Amicable settlement (kasunduan)
//   - Certificate to File Action
// Every document has the barangay letterhead, a control number and signature lines.
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { BARANGAY, ROOT } from '../config.js';
import { getDb } from '../db/index.js';
import { KP_STAGES } from './incidentRules.js';
import { AppError, NotFoundError } from '../utils/errors.js';
import { nowPH } from '../utils/dates.js';

const LOGO = path.join(ROOT, 'public', 'img', 'alisto', 'logo-clean.png');
const NAVY = '#03204C';
const GOLD = '#D4AF37';
const INK = '#16202e';
const MUTED = '#5b6573';
const L = 56;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (v) => (v ? `${MONTHS[Number(v.slice(5, 7)) - 1]} ${Number(v.slice(8, 10))}, ${v.slice(0, 4)}` : '');
function longDateTime(v) {
  if (!v) return '';
  const [h, m] = v.slice(11, 16).split(':').map(Number);
  return `${longDate(v)}, ${((h + 11) % 12) + 1}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}
const ordinalDay = (d) => `${d}${d % 10 === 1 && d !== 11 ? 'st' : d % 10 === 2 && d !== 12 ? 'nd' : d % 10 === 3 && d !== 13 ? 'rd' : 'th'}`;

function officials() {
  const first = (role) => getDb().prepare(`SELECT full_name FROM users WHERE role = ? AND status = 'active' ORDER BY id LIMIT 1`).get(role)?.full_name ?? '';
  return { secretary: first('secretary'), captain: first('captain') };
}

function loadCase(id) {
  const db = getDb();
  const incident = db
    .prepare(
      `SELECT i.*, p.name AS purok_name, u.full_name AS recorded_by_name FROM incidents i
       JOIN puroks p ON p.id = i.purok_id JOIN users u ON u.id = i.recorded_by WHERE i.id = ?`,
    )
    .get(id);
  if (!incident) throw new NotFoundError('Blotter entry');
  const parties = db.prepare('SELECT * FROM incident_parties WHERE incident_id = ? ORDER BY id').all(id);
  const by = (role) => parties.filter((p) => p.party_role === role);
  return { incident, parties, complainants: by('complainant'), respondents: by('respondent'), witnesses: by('witness') };
}

const names = (list) => list.map((p) => p.full_name).join(', ') || '—';

function newDoc(stream, title) {
  const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 50, left: L, right: L }, info: { Title: title, Author: `Barangay ${BARANGAY.name}` } });
  doc.pipe(stream);
  const W = doc.page.width - 2 * L;
  if (fs.existsSync(LOGO)) doc.image(LOGO, L, 36, { height: 60 });
  doc.fillColor(MUTED).font('Helvetica').fontSize(9).text('Republic of the Philippines', L, 40, { width: W, align: 'center' });
  doc.text(`Province of ${BARANGAY.province} · Municipality of ${BARANGAY.municipality}`, { width: W, align: 'center' });
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(15).text(`BARANGAY ${BARANGAY.name.toUpperCase()}`, { width: W, align: 'center' });
  doc.fillColor(INK).font('Helvetica').fontSize(9.5).text('Office of the Punong Barangay · Lupong Tagapamayapa', { width: W, align: 'center' });
  doc.moveTo(L, 108).lineTo(L + W, 108).lineWidth(2).strokeColor(GOLD).stroke();
  doc.y = 124;
  return { doc, W };
}

function heading(doc, W, title, controlNo) {
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(16).text(title, L, doc.y, { width: W, align: 'center', characterSpacing: 1 });
  if (controlNo) doc.moveDown(0.2).fillColor(MUTED).font('Helvetica').fontSize(9).text(controlNo, { width: W, align: 'center' });
  doc.moveDown(1.2);
}

function caseCaption(doc, W, c) {
  const y = doc.y;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(names(c.complainants), L, y, { width: W * 0.55 });
  doc.font('Helvetica').fillColor(MUTED).fontSize(9).text('Complainant(s)', { width: W * 0.55 });
  doc.moveDown(0.4).fillColor(INK).font('Helvetica-Oblique').fontSize(10).text('— against —', { width: W * 0.55 });
  doc.moveDown(0.4).fillColor(INK).font('Helvetica-Bold').fontSize(10).text(names(c.respondents), { width: W * 0.55 });
  doc.font('Helvetica').fillColor(MUTED).fontSize(9).text('Respondent(s)', { width: W * 0.55 });
  const endY = doc.y;
  doc.fillColor(INK).font('Helvetica').fontSize(10)
    .text(`Barangay Case No. ${c.incident.blotter_no}`, L + W * 0.6, y, { width: W * 0.4 })
    .text(`For: ${c.incident.title}`, { width: W * 0.4 });
  doc.y = Math.max(endY, doc.y) + 18;
}

function body(doc, W, text, opts = {}) {
  doc.fillColor(INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size ?? 10.5).text(text, L, doc.y, { width: W, align: 'justify', lineGap: 3, ...opts });
  doc.moveDown(0.8);
}

function signatures(doc, W, blocks) {
  doc.moveDown(2);
  if (doc.y > doc.page.height - 170) doc.addPage();
  const colW = (W - (blocks.length - 1) * 30) / blocks.length;
  const y = doc.y;
  blocks.forEach((b, i) => {
    const x = L + i * (colW + 30);
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(b.caption ?? '', x, y, { width: colW });
    doc.moveTo(x, y + 44).lineTo(x + colW, y + 44).lineWidth(0.8).strokeColor(INK).stroke();
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text((b.name || ' ').toUpperCase(), x, y + 48, { width: colW, align: 'center' });
    doc.fillColor(MUTED).font('Helvetica').fontSize(9).text(b.title, x, doc.y, { width: colW, align: 'center' });
  });
  doc.y = y + 90;
}

// ---------------------------------------------------------------- documents --

/** Certified true copy of a blotter entry, with every party and the case history. */
export function writeCertifiedCopy(id, { purpose = '', requestedBy = '' } = {}, stream) {
  const c = loadCase(id);
  const i = c.incident;
  if (i.voided_at) throw new AppError('A voided entry cannot be certified', 409);
  const people = officials();
  const now = nowPH();
  const { doc, W } = newDoc(stream, `Certified copy ${i.blotter_no}`);
  heading(doc, W, 'CERTIFIED TRUE COPY OF BLOTTER ENTRY', `Blotter No. ${i.blotter_no}`);

  const rows = [
    ['Date and time of incident', longDateTime(i.incident_at)],
    ['Place', [i.location_detail, i.location_detail?.includes(i.purok_name) ? null : i.purok_name, `Barangay ${BARANGAY.name}`].filter(Boolean).join(', ')],
    ['Nature of incident', i.title],
    ['Recorded', `${longDateTime(i.created_at)} by ${i.recorded_by_name}`],
    ['Status', i.status.replaceAll('_', ' ').replace('cfa issued', 'certificate to file action issued')],
  ];
  for (const [k, v] of rows) {
    const y = doc.y;
    doc.fillColor(MUTED).font('Helvetica').fontSize(9.5).text(k, L, y, { width: 150 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(v, L + 155, y, { width: W - 155 });
    doc.moveDown(0.35);
  }
  doc.moveDown(0.6);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10.5).text('Persons involved', L, doc.y);
  doc.moveDown(0.3);
  for (const p of c.parties) {
    const extra = [p.age ? `${p.age} yrs` : '', p.sex ?? '', p.address ?? ''].filter(Boolean).join(' · ');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(`${p.party_role[0].toUpperCase()}${p.party_role.slice(1)}: `, L, doc.y, { continued: true })
      .font('Helvetica').text(`${p.full_name}${extra ? ` (${extra})` : ''}`);
  }
  doc.moveDown(0.8);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10.5).text('Narrative', L, doc.y);
  doc.moveDown(0.3);
  body(doc, W, i.narrative);
  if (i.action_taken) {
    doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10.5).text('Action taken', L, doc.y);
    doc.moveDown(0.3);
    body(doc, W, i.action_taken);
  }
  const forWhom = requestedBy ? ` upon the request of ${requestedBy}` : '';
  const forWhat = purpose ? ` for the purpose of ${purpose}` : ' for whatever legal purpose it may serve';
  const d = Number(now.slice(8, 10));
  body(
    doc,
    W,
    `I HEREBY CERTIFY that the foregoing is a true and correct copy of the entry in the blotter book of Barangay ${BARANGAY.name}, ${BARANGAY.municipality}, ${BARANGAY.province}. This certification is issued${forWhom}${forWhat}. Issued this ${ordinalDay(d)} day of ${MONTHS[Number(now.slice(5, 7)) - 1]} ${now.slice(0, 4)}.`,
  );
  signatures(doc, W, [
    { caption: 'Certified by:', name: people.secretary, title: 'Barangay Secretary' },
    { caption: 'Attested by:', name: people.captain, title: 'Punong Barangay' },
  ]);
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5).text('Not valid without the barangay dry seal.', L, doc.y, { width: W });
  doc.end();
}

/** Summons (patawag) to the respondent for a Lupon hearing. */
export function writeSummons(id, hearing, stream) {
  const c = loadCase(id);
  const people = officials();
  const stage = KP_STAGES[hearing.stage]?.label ?? 'Mediation';
  const { doc, W } = newDoc(stream, `Summons ${c.incident.blotter_no}`);
  heading(doc, W, 'SUMMONS', `KP Form · ${stage}`);
  caseCaption(doc, W, c);
  body(doc, W, `TO: ${names(c.respondents)}`, { bold: true });
  body(
    doc,
    W,
    `You are hereby summoned to appear in person before ${hearing.stage === 'conciliation' ? 'the Pangkat ng Tagapagkasundo' : 'me, the Punong Barangay'} on ${longDateTime(hearing.scheduled_at)} at the ${hearing.venue}, ${BARANGAY.name}, ${BARANGAY.municipality}, then and there to answer the complaint made before me, copy of which is attached hereto, for ${hearing.stage === 'conciliation' ? 'conciliation' : 'mediation'} of your dispute with the complainant(s).`,
  );
  body(
    doc,
    W,
    'You are hereby warned that if you refuse or willfully fail to appear in obedience to this summons, you shall be barred from filing any counterclaim arising from said complaint, and may be cited for indirect contempt of court.',
  );
  const n = nowPH();
  body(doc, W, `Issued this ${ordinalDay(Number(n.slice(8, 10)))} day of ${MONTHS[Number(n.slice(5, 7)) - 1]} ${n.slice(0, 4)}.`);
  signatures(doc, W, [{ caption: '', name: people.captain, title: 'Punong Barangay / Lupon Chairman' }]);
  doc.moveDown(1);
  doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(10).text("OFFICER'S RETURN", L, doc.y);
  body(doc, W, 'I served this summons upon the respondent on ____________________ by:  [ ] handing it to the respondent personally   [ ] leaving it at the residence with ____________________, a person of suitable age and discretion.', { size: 9.5 });
  signatures(doc, W, [{ caption: 'Received by respondent:', name: '', title: 'Signature and date' }, { caption: 'Served by:', name: '', title: 'Barangay Tanod / Officer' }]);
  doc.end();
}

/** Amicable settlement (kasunduan) with the 10-day repudiation notice. */
export function writeSettlement(id, settlementId, stream) {
  const c = loadCase(id);
  const st = getDb().prepare('SELECT * FROM settlements WHERE id = ? AND incident_id = ?').get(settlementId, id);
  if (!st) throw new NotFoundError('Settlement');
  const people = officials();
  const { doc, W } = newDoc(stream, `Amicable settlement ${c.incident.blotter_no}`);
  heading(doc, W, 'AMICABLE SETTLEMENT', '(Kasunduan)');
  caseCaption(doc, W, c);
  body(doc, W, 'We, the complainant(s) and respondent(s) in the above-captioned case, do hereby agree to settle our dispute as follows:');
  doc.rect(L, doc.y, W, 4).fill(GOLD);
  doc.moveDown(0.8);
  body(doc, W, st.terms);
  body(doc, W, 'and bind ourselves to comply honestly and faithfully with the above terms of settlement.');
  body(doc, W, `Entered into this ${ordinalDay(Number(st.agreed_at.slice(8, 10)))} day of ${MONTHS[Number(st.agreed_at.slice(5, 7)) - 1]} ${st.agreed_at.slice(0, 4)}.`);
  signatures(doc, W, [
    { caption: 'Complainant(s):', name: names(c.complainants), title: 'Signature' },
    { caption: 'Respondent(s):', name: names(c.respondents), title: 'Signature' },
  ]);
  body(
    doc,
    W,
    `ATTESTATION: I hereby certify that the foregoing amicable settlement was entered into by the parties freely and voluntarily, after I had explained to them the nature and consequence of such settlement. Either party may repudiate this settlement by filing a sworn statement with the Lupon Chairman within ten (10) days from today, that is, on or before ${longDate(st.repudiation_until)}, on the ground that consent was vitiated by fraud, violence or intimidation.`,
    { size: 9.5 },
  );
  signatures(doc, W, [{ caption: '', name: people.captain, title: st.stage === 'conciliation' ? 'Pangkat Chairman / Lupon Chairman' : 'Punong Barangay / Lupon Chairman' }]);
  doc.end();
}

/** Certificate to File Action (the Lupon could not settle the case). */
export function writeCfa(id, stream) {
  const c = loadCase(id);
  const i = c.incident;
  if (i.status !== 'cfa_issued' || !i.cfa_no) throw new AppError('No certificate to file action was issued for this case', 409);
  const people = officials();
  const { doc, W } = newDoc(stream, `Certificate to file action ${i.cfa_no}`);
  heading(doc, W, 'CERTIFICATION TO FILE ACTION', `Control No. ${i.cfa_no}`);
  caseCaption(doc, W, c);
  body(doc, W, 'This is to certify that:');
  const items = [
    `There has been a personal confrontation between the parties before the Punong Barangay / Pangkat ng Tagapagkasundo, but mediation and conciliation failed;`,
    `Therefore, the corresponding complaint for the dispute may now be filed in court or before the government office concerned.`,
  ];
  items.forEach((t, n) => body(doc, W, `${n + 1}.  ${t}`));
  if (i.action_taken) body(doc, W, `Remarks: ${i.action_taken}`, { size: 9.5 });
  body(doc, W, `Issued this ${ordinalDay(Number(i.cfa_issued_at.slice(8, 10)))} day of ${MONTHS[Number(i.cfa_issued_at.slice(5, 7)) - 1]} ${i.cfa_issued_at.slice(0, 4)}.`);
  signatures(doc, W, [
    { caption: 'Attested by:', name: people.secretary, title: 'Lupon Secretary' },
    { caption: '', name: people.captain, title: 'Punong Barangay / Lupon Chairman' },
  ]);
  doc.fillColor(MUTED).font('Helvetica-Oblique').fontSize(8.5).text('Not valid without the barangay dry seal.', L, doc.y, { width: W });
  doc.end();
}


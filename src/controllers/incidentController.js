// Request handlers for /api/incidents
import {
  changeIncidentStatus,
  createHearing,
  createIncident,
  extendConciliation,
  getHearing,
  referToPangkat,
  searchPeople,
  updateHearing,
  voidIncident,
  getIncident,
  listAllIncidents,
  listIncidents,
  updateIncident,
} from '../services/incidentService.js';
import { parseIncident } from '../validators/schemas.js';
import { parseId } from '../utils/validate.js';
import { addAttachment, openAttachment, removeAttachment } from '../services/attachmentService.js';
import { writeCertifiedCopy, writeCfa, writeSettlement, writeSummons } from '../services/caseDocuments.js';
import { audit } from '../services/auditService.js';
import { AppError } from '../utils/errors.js';
import { assertComplainantsVerified, residentForParty, setPartyEmail } from '../services/residentService.js';
import { logManual, sendNow } from '../services/notificationService.js';

export function list(req, res) {
  res.json(listIncidents(req.validQuery, req.user));
}

/** Lightweight list for the map: only rows with a pin. */
export function mapPoints(req, res) {
  const { from, to, category, status, purok_id } = req.validQuery;
  const data = listAllIncidents({ from, to, category, status, purok_id })
    .filter((i) => i.lat !== null && i.lng !== null)
    .map(({ id, blotter_no, title, category_label, status, status_label, incident_at, purok_name, lat, lng }) => ({
      id, blotter_no, title, category_label, status, status_label, incident_at, purok_name, lat, lng,
    }));
  res.json({ data });
}

export function show(req, res) {
  res.json({ incident: getIncident(parseId(req.params.id), req.user) });
}

export function create(req, res) {
  const incident = createIncident(parseIncident(req.body), req.user);
  res.status(201).location(`/api/incidents/${incident.id}`).json({ incident });
}

export function update(req, res) {
  const incident = updateIncident(parseId(req.params.id), parseIncident(req.body), req.user);
  res.json({ incident });
}

export function changeStatus(req, res) {
  const incident = changeIncidentStatus(parseId(req.params.id), req.valid, req.user);
  res.json({ incident });
}

/** Blotter entries are never deleted (a real blotter book keeps every page). */
export function remove(_req, _res) {
  throw new AppError('Blotter entries cannot be deleted. Void the entry instead, with a reason.', 405);
}

export function voidEntry(req, res) {
  res.json({ incident: voidIncident(parseId(req.params.id), req.valid.reason, req.user) });
}

// ---- Lupon (Katarungang Pambarangay) ----
export function referPangkat(req, res) {
  res.json({ incident: referToPangkat(parseId(req.params.id), req.valid.remarks ?? '', req.user) });
}

export function extend(req, res) {
  res.json({ incident: extendConciliation(parseId(req.params.id), req.valid.remarks ?? '', req.user) });
}

export function addHearing(req, res) {
  res.status(201).json({ incident: createHearing(parseId(req.params.id), req.valid, req.user) });
}

export function editHearing(req, res) {
  res.json({ incident: updateHearing(parseId(req.params.id), parseId(req.params.hid), req.valid, req.user) });
}

// ---- Printable documents (secretary and captain); every download is in the audit trail ----
function sendPdf(req, res, kind, fileName, write) {
  const id = parseId(req.params.id);
  res.type('application/pdf');
  res.set('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${fileName}"`);
  write(id, res);
  audit({ userId: req.user.id, action: `print:${kind}`, entity: 'incident', entityId: id });
}

export function certifiedCopy(req, res) {
  const { purpose, requested_by: requestedBy } = req.validQuery;
  getIncident(parseId(req.params.id), req.user); // 404 before any bytes are sent
  // Like the hall: a certified copy is only released once the complainant's identity is confirmed.
  assertComplainantsVerified(parseId(req.params.id), 'A certified copy');
  sendPdf(req, res, 'certified_copy', `certified-copy-${req.params.id}.pdf`, (id, out) => writeCertifiedCopy(id, { purpose, requestedBy }, out));
}

export function summons(req, res) {
  const id = parseId(req.params.id);
  const hearing = getHearing(id, parseId(req.params.hid));
  sendPdf(req, res, 'summons', `summons-${id}-${hearing.id}.pdf`, (_id, out) => writeSummons(id, hearing, out));
}

export function settlementPdf(req, res) {
  const id = parseId(req.params.id);
  const sid = parseId(req.params.sid);
  getIncident(id, req.user);
  sendPdf(req, res, 'settlement', `kasunduan-${id}.pdf`, (_id, out) => writeSettlement(id, sid, out));
}

export function cfaPdf(req, res) {
  const id = parseId(req.params.id);
  const incident = getIncident(id, req.user);
  if (incident.status !== 'cfa_issued') throw new AppError('No certificate to file action was issued for this case', 409);
  sendPdf(req, res, 'cfa', `certificate-to-file-action-${incident.cfa_no}.pdf`, (_id, out) => writeCfa(id, out));
}

// ---- Attachments ----
export function upload(req, res) {
  const attachment = addAttachment(
    parseId(req.params.id),
    { buffer: req.body, fileName: decodeURIComponent(req.get('x-file-name') ?? ''), caption: req.query.caption },
    req.user,
  );
  res.status(201).json({ attachment });
}

export function attachment(req, res) {
  const { file, row } = openAttachment(parseId(req.params.id), parseId(req.params.aid), req.user);
  res.type(row.mime);
  res.set('Content-Disposition', `${row.mime === 'application/pdf' && !req.query.download ? 'inline' : req.query.download ? 'attachment' : 'inline'}; filename="${encodeURIComponent(row.file_name)}"`);
  res.set('Cache-Control', 'private, max-age=300');
  res.sendFile(file);
}

export function deleteAttachment(req, res) {
  removeAttachment(parseId(req.params.id), parseId(req.params.aid), req.user);
  res.status(204).end();
}

// ---- Email updates to complainants and respondents ----
// "Send email now" goes out through Mailjet; email_manual only records an email the
// secretary opened in their own email app.
export async function manualNotice(req, res) {
  const id = parseId(req.params.id);
  const result = req.valid.channel === 'email' ? await sendNow(id, req.valid, req.user) : logManual(id, req.valid, req.user);
  res.status(201).json(result);
}

// A respondent (or complainant) with no resident record gets one, so their email can be kept.
export function partyResident(req, res) {
  const result = residentForParty(parseId(req.params.id), parseId(req.params.pid), req.user);
  res.status(result.created ? 201 : 200).json(result);
}

// Add or change a complainant's or respondent's email and consent from the entry.
export function partyEmail(req, res) {
  res.json(setPartyEmail(parseId(req.params.id), parseId(req.params.pid), req.valid, req.user));
}

// ---- Person lookup ----
export function people(req, res) {
  res.json({ data: searchPeople(req.validQuery.q) });
}

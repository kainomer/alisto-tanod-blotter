// Photos and documents attached to a blotter entry, as evidence. Files are stored in
// config.uploadsDir under random names; the real type is checked from the first bytes
// of the file, never trusted from the browser.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { audit } from './auditService.js';
import { canSeePersonalDetails } from './incidentRules.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { nowPH } from '../utils/dates.js';

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_PER_INCIDENT = 10;

/** Detect the file type from its signature. Returns { mime, ext } or null. */
export function sniff(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: 'image/png', ext: 'png' };
  if (buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP') return { mime: 'image/webp', ext: 'webp' };
  if (buf.toString('ascii', 0, 5) === '%PDF-') return { mime: 'application/pdf', ext: 'pdf' };
  return null;
}

function cleanName(name, ext) {
  const base = String(name ?? '').split(/[\/]/).pop().replace(/[^\p{L}\p{N} ._()-]/gu, '').trim().slice(0, 80);
  return base ? (base.toLowerCase().endsWith(`.${ext}`) ? base : `${base}.${ext}`) : `attachment.${ext}`;
}

function incidentFor(id) {
  const incident = getDb().prepare('SELECT id, recorded_by, voided_at, blotter_no FROM incidents WHERE id = ?').get(id);
  if (!incident) throw new NotFoundError('Blotter entry');
  return incident;
}

export function addAttachment(incidentId, { buffer, fileName, caption }, user) {
  const incident = incidentFor(incidentId);
  if (!canSeePersonalDetails(incident, user)) throw new ForbiddenError('Tanods can only attach files to entries they recorded');
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  if (!buffer?.length) throw new ValidationError('Choose a photo or PDF to attach');
  if (buffer.length > MAX_BYTES) throw new AppError('The file is larger than 5 MB', 413);
  const type = sniff(buffer);
  if (!type) throw new ValidationError('Only photos (JPG, PNG, WEBP) and PDF files can be attached');
  const count = getDb().prepare('SELECT COUNT(*) AS n FROM attachments WHERE incident_id = ?').get(incidentId).n;
  if (count >= MAX_PER_INCIDENT) throw new AppError(`An entry can have at most ${MAX_PER_INCIDENT} attachments`, 409);

  fs.mkdirSync(config.uploadsDir, { recursive: true });
  const storedName = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
  fs.writeFileSync(path.join(config.uploadsDir, storedName), buffer, { flag: 'wx' });
  const name = cleanName(fileName, type.ext);
  const info = getDb()
    .prepare(
      `INSERT INTO attachments (incident_id, file_name, mime, size, stored_name, caption, uploaded_by, uploaded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(incidentId, name, type.mime, buffer.length, storedName, caption?.trim().slice(0, 140) || null, user.id, nowPH());
  audit({ userId: user.id, action: 'attach', entity: 'incident', entityId: incidentId, details: { file: name } });
  return { id: info.lastInsertRowid, file_name: name, mime: type.mime, size: buffer.length };
}

/** Returns { file, row } for streaming, after the same visibility check as the entry. */
export function openAttachment(incidentId, attachmentId, user) {
  const incident = incidentFor(incidentId);
  if (!canSeePersonalDetails(incident, user)) throw new ForbiddenError('Attachments are only visible to the office and the tanod who recorded the entry');
  const row = getDb().prepare('SELECT * FROM attachments WHERE id = ? AND incident_id = ?').get(attachmentId, incidentId);
  if (!row) throw new NotFoundError('Attachment');
  const file = path.join(config.uploadsDir, row.stored_name);
  if (!fs.existsSync(file)) throw new NotFoundError('Attachment file');
  return { file, row };
}

/** Captain only. Removing evidence is recorded in the audit trail with the file name. */
export function removeAttachment(incidentId, attachmentId, user) {
  if (user.role !== 'captain') throw new ForbiddenError('Only the barangay captain can remove attachments');
  const row = getDb().prepare('SELECT * FROM attachments WHERE id = ? AND incident_id = ?').get(attachmentId, incidentId);
  if (!row) throw new NotFoundError('Attachment');
  getDb().prepare('DELETE FROM attachments WHERE id = ?').run(attachmentId);
  fs.rmSync(path.join(config.uploadsDir, row.stored_name), { force: true });
  audit({ userId: user.id, action: 'attachment:remove', entity: 'incident', entityId: incidentId, details: { file: row.file_name } });
}

// Residents: one record per person who comes to the barangay hall, so every blotter entry
// of the same complainant can be tracked, and the office can confirm their identity with a
// valid ID before the case moves on (the way the desk at the hall does it).
//
//   Filing:        never blocked. The incident is recorded right away, like the logbook.
//   Verification:  secretary or captain checks the ID (type, number, optional photo).
//   On hold:       mediation, hearings, settlement and certificates wait until every
//                  complainant's ID is verified.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { audit } from './auditService.js';
import { sniff, MAX_BYTES } from './attachmentService.js';
import { ROLES } from './roles.js';
import { notifyParties, emailsForResident } from './notificationService.js';
import { categoryLabel, statusLabel } from './incidentRules.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { nowPH } from '../utils/dates.js';

/** IDs commonly accepted at the barangay hall. */
export const ID_TYPES = Object.freeze([
  { value: 'philsys', label: 'PhilSys National ID' },
  { value: 'drivers_license', label: "Driver's license" },
  { value: 'passport', label: 'Passport' },
  { value: 'umid', label: 'UMID / SSS ID' },
  { value: 'philhealth', label: 'PhilHealth ID' },
  { value: 'voters', label: "Voter's ID / certification" },
  { value: 'postal', label: 'Postal ID' },
  { value: 'prc', label: 'PRC ID' },
  { value: 'senior', label: 'Senior citizen ID' },
  { value: 'pwd', label: 'PWD ID' },
  { value: 'barangay', label: 'Barangay ID' },
  { value: 'school', label: 'School ID' },
  { value: 'other', label: 'Other government-issued ID' },
]);
export const ID_TYPE_VALUES = ID_TYPES.map((t) => t.value);
export const ID_STATUSES = Object.freeze([
  { value: 'unverified', label: 'ID not yet verified' },
  { value: 'verified', label: 'ID verified' },
  { value: 'rejected', label: 'ID rejected' },
]);
export const ID_STATUS_VALUES = ID_STATUSES.map((s) => s.value);

/** Case actions that wait for a verified complainant ID. */
export const NEEDS_VERIFIED_ID = Object.freeze(['under_mediation', 'settled', 'cfa_issued']);

const isOffice = (user) => user?.role === ROLES.SECRETARY || user?.role === ROLES.CAPTAIN;
const idTypeLabel = (value) => ID_TYPES.find((t) => t.value === value)?.label ?? value;
const idStatusLabel = (value) => ID_STATUSES.find((s) => s.value === value)?.label ?? value;
/** "Purok 3, Bolasi, …" -> the id of Purok 3, so a record made from a blotter entry has its purok. */
export function purokFromAddress(address) {
  const n = /purok\s*(\d+)/i.exec(String(address ?? ''))?.[1];
  if (!n) return null;
  return getDb().prepare("SELECT id FROM puroks WHERE name = ? OR name LIKE ? ORDER BY id LIMIT 1").get(`Purok ${Number(n)}`, `Purok ${Number(n)} %`)?.id ?? null;
}

const normalName = (name) => String(name ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Only the last 4 characters of an ID number are shown outside the office (RA 10173). */
export function maskIdNumber(value) {
  if (!value) return null;
  const clean = String(value);
  return clean.length <= 4 ? '••••' : `••••${clean.slice(-4)}`;
}

/** Whole years between a YYYY-MM-DD birthdate and today (PH time). */
export function ageFrom(birthdate, today = nowPH().slice(0, 10)) {
  if (!birthdate) return null;
  let age = Number(today.slice(0, 4)) - Number(birthdate.slice(0, 4));
  if (today.slice(5) < birthdate.slice(5)) age -= 1;
  return age >= 0 && age <= 120 ? age : null;
}

const SELECT = `
  SELECT r.*, p.name AS purok_name, vu.full_name AS verified_by_name, cu.full_name AS created_by_name, ku.full_name AS consent_by_name,
         (SELECT COUNT(*) FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
            WHERE x.resident_id = r.id AND i.voided_at IS NULL) AS case_count,
         (SELECT COUNT(*) FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
            WHERE x.resident_id = r.id AND x.party_role = 'complainant' AND i.voided_at IS NULL) AS complainant_count
  FROM residents r
  LEFT JOIN puroks p ON p.id = r.purok_id
  LEFT JOIN users vu ON vu.id = r.verified_by
  LEFT JOIN users cu ON cu.id = r.created_by
  LEFT JOIN users ku ON ku.id = r.consent_by`;

/** What a user may see of a resident: tanods get the name, purok and ID status only. */
function view(row, user) {
  const office = isOffice(user);
  const out = {
    id: row.id,
    full_name: row.full_name,
    purok_id: row.purok_id,
    purok_name: row.purok_name,
    is_resident: Boolean(row.is_resident),
    sex: row.sex,
    age: ageFrom(row.birthdate),
    id_type: row.id_type,
    id_type_label: row.id_type ? idTypeLabel(row.id_type) : null,
    id_number: office ? row.id_number : maskIdNumber(row.id_number),
    has_id_photo: Boolean(row.id_file),
    id_status: row.id_status,
    id_status_label: idStatusLabel(row.id_status),
    case_count: row.case_count,
    complainant_count: row.complainant_count,
  };
  if (!office) return out;
  return {
    ...out,
    birthdate: row.birthdate,
    contact_no: row.contact_no,
    email: row.email,
    notify_ok: Boolean(row.notify_ok),
    consent_at: row.consent_at,
    consent_by_name: row.consent_by_name,
    address: row.address,
    id_note: row.id_note,
    verified_by_name: row.verified_by_name,
    verified_at: row.verified_at,
    created_by_name: row.created_by_name,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function findRow(id) {
  const row = getDb().prepare(`${SELECT} WHERE r.id = ?`).get(id);
  if (!row) throw new NotFoundError('Resident record');
  return row;
}

function assertPurok(purokId) {
  if (purokId && !getDb().prepare('SELECT 1 FROM puroks WHERE id = ?').get(purokId)) {
    throw new ValidationError('Selected purok does not exist', [{ field: 'purok_id', message: 'Selected purok does not exist' }]);
  }
}

/** Search residents (every role: the tanod picks the complainant on the blotter form). */
export function listResidents({ q, id_status: status, purok_id: purokId, page = 1, limit = 20 } = {}, user) {
  const where = [];
  const params = {};
  if (q) {
    where.push('(r.full_name LIKE @q OR r.address LIKE @q)');
    params.q = `%${q.trim().replace(/\s+/g, ' ')}%`;
  }
  if (status) {
    where.push('r.id_status = @status');
    params.status = status;
  }
  if (purokId) {
    where.push('r.purok_id = @purok');
    params.purok = purokId;
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM residents r ${sql}`).get(params).n;
  const data = db
    .prepare(`${SELECT} ${sql} ORDER BY r.full_name COLLATE NOCASE, r.id LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit, offset: (page - 1) * limit })
    .map((r) => view(r, user));
  const counts = Object.fromEntries(ID_STATUS_VALUES.map((s) => [s, 0]));
  for (const c of db.prepare('SELECT id_status, COUNT(*) AS n FROM residents GROUP BY id_status').all()) counts[c.id_status] = c.n;
  return { data, counts, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

/** Full record with every blotter entry the person appears in (secretary and captain). */
export function getResident(id, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain can open resident records');
  const row = findRow(id);
  const cases = getDb()
    .prepare(
      `SELECT x.party_role, i.id AS incident_id, i.blotter_no, i.title, i.category, i.incident_at, i.status, i.voided_at
       FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
       WHERE x.resident_id = ? ORDER BY i.incident_at DESC, i.id DESC`,
    )
    .all(id)
    .map((c) => ({ ...c, status_label: statusLabel(c.status), category_label: categoryLabel(c.category) }));
  const live = cases.filter((c) => !c.voided_at);
  const counts = { complainant: 0, respondent: 0, witness: 0 };
  for (const c of live) counts[c.party_role] += 1;
  const onHold = live.filter((c) => c.party_role === 'complainant' && c.status === 'filed').length;
  return {
    resident: view(row, user),
    cases,
    counts,
    emails: emailsForResident(id),
    on_hold: row.id_status === 'verified' ? 0 : onHold,
    permissions: { canEdit: true, canVerify: true, canUploadId: true },
  };
}

/** Same name and birthdate (or same name and address when no birthdate) = probably the same person. */
function findDuplicate({ full_name: name, birthdate, address }, exceptId = 0) {
  const rows = getDb()
    .prepare('SELECT id, full_name, birthdate, address FROM residents WHERE full_name = ? COLLATE NOCASE AND id != ?')
    .all(name.trim().replace(/\s+/g, ' '), exceptId);
  return rows.find((r) =>
    birthdate && r.birthdate ? r.birthdate === birthdate : normalName(r.address) === normalName(address),
  );
}

export function createResident(data, user) {
  assertPurok(data.purok_id);
  const duplicate = findDuplicate(data);
  if (duplicate) {
    throw new AppError(`${duplicate.full_name} already has a resident record. Open it instead of making a second one.`, 409, [
      { field: 'full_name', message: 'This person already has a record', existing_id: duplicate.id },
    ]);
  }
  const now = nowPH();
  const info = getDb()
    .prepare(
      `INSERT INTO residents (full_name, birthdate, sex, contact_no, email, notify_ok, consent_at, consent_by, address, purok_id, is_resident,
         id_type, id_number, created_by, created_at, updated_at)
       VALUES (@full_name, @birthdate, @sex, @contact_no, @email, @notify_ok, @consent_at, @consent_by, @address, @purok_id, @is_resident,
         @id_type, @id_number, @created_by, @now, @now)`,
    )
    .run({
      ...data, full_name: data.full_name.replace(/\s+/g, ' '), is_resident: data.is_resident !== false, created_by: user.id, now,
      consent_at: data.notify_ok ? now : null, consent_by: data.notify_ok ? user.id : null,
    });
  const id = info.lastInsertRowid;
  audit({ userId: user.id, action: 'resident:create', entity: 'resident', entityId: id });
  if (data.notify_ok) audit({ userId: user.id, action: 'resident:consent_given', entity: 'resident', entityId: id });
  return view(findRow(id), user);
}

/** Office only. Changing the ID type or number of a verified record sends it back for checking. */
export function updateResident(id, data, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain can edit resident records');
  const row = findRow(id);
  assertPurok(data.purok_id);
  const duplicate = findDuplicate(data, id);
  if (duplicate) throw new ConflictError(`Another record already has the name ${duplicate.full_name} with the same birthdate or address`);
  const idChanged = (data.id_type ?? null) !== row.id_type || (data.id_number ?? null) !== row.id_number;
  const resetStatus = idChanged && row.id_status !== 'unverified';
  // Consent is proof, not just a checkbox: keep when it was given and who recorded it.
  const consentChange = Boolean(data.notify_ok) === Boolean(row.notify_ok) ? null : data.notify_ok ? 'given' : 'withdrawn';
  const now = nowPH();
  getDb()
    .prepare(
      `UPDATE residents SET full_name=@full_name, birthdate=@birthdate, sex=@sex, contact_no=@contact_no, email=@email,
         notify_ok=@notify_ok, address=@address,
         ${consentChange ? 'consent_at=@consent_at, consent_by=@consent_by,' : ''}
         purok_id=@purok_id, is_resident=@is_resident, id_type=@id_type, id_number=@id_number, updated_at=@now
         ${resetStatus ? ", id_status='unverified', verified_by=NULL, verified_at=NULL, id_note=NULL" : ''}
       WHERE id=@id`,
    )
    .run({
      ...data, full_name: data.full_name.replace(/\s+/g, ' '), is_resident: data.is_resident !== false, id, now,
      ...(consentChange ? { consent_at: consentChange === 'given' ? now : null, consent_by: consentChange === 'given' ? user.id : null } : {}),
    });
  audit({ userId: user.id, action: 'resident:update', entity: 'resident', entityId: id, details: resetStatus ? { id_status: 'unverified' } : undefined });
  if (consentChange) audit({ userId: user.id, action: `resident:consent_${consentChange}`, entity: 'resident', entityId: id });
  return view(findRow(id), user);
}

/**
 * Photo or scan of the ID (JPG, PNG, WEBP or PDF). Any role may send one for a record that
 * is not yet verified (the tanod at the desk can take the photo); replacing the ID of a
 * verified record is for the office. A new photo always needs a new check.
 */
export function saveIdPhoto(id, buffer, user) {
  const row = findRow(id);
  if (row.id_status === 'verified' && !isOffice(user)) throw new ForbiddenError('This ID is already verified. Ask the secretary to replace it.');
  if (!buffer?.length) throw new ValidationError('Choose a photo or scan of the ID');
  if (buffer.length > MAX_BYTES) throw new AppError('The file is larger than 5 MB', 413);
  const type = sniff(buffer);
  if (!type) throw new ValidationError('Only photos (JPG, PNG, WEBP) and PDF scans of the ID can be uploaded');
  const dir = path.join(config.uploadsDir, 'ids');
  fs.mkdirSync(dir, { recursive: true });
  const stored = `${crypto.randomBytes(16).toString('hex')}.${type.ext}`;
  fs.writeFileSync(path.join(dir, stored), buffer, { flag: 'wx' });
  getDb()
    .prepare(
      `UPDATE residents SET id_file = ?, id_mime = ?, id_status = 'unverified', verified_by = NULL, verified_at = NULL,
         id_note = NULL, updated_at = ? WHERE id = ?`,
    )
    .run(stored, type.mime, nowPH(), id);
  if (row.id_file) fs.rmSync(path.join(dir, row.id_file), { force: true });
  audit({ userId: user.id, action: 'resident:id_upload', entity: 'resident', entityId: id });
  return view(findRow(id), user);
}

/** The ID photo itself: secretary and captain only, and every view is in the audit trail. */
export function openIdPhoto(id, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain can view ID photos');
  const row = findRow(id);
  if (!row.id_file) throw new NotFoundError('ID photo');
  const file = path.join(config.uploadsDir, 'ids', row.id_file);
  if (!fs.existsSync(file)) throw new NotFoundError('ID photo file');
  audit({ userId: user.id, action: 'resident:id_view', entity: 'resident', entityId: id });
  return { file, mime: row.id_mime };
}

/** Secretary or captain marks the ID as verified (or rejected, with the reason). */
export function decideId(id, { decision, note }, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain can verify IDs');
  const row = findRow(id);
  if (decision === 'verified') {
    if (!row.id_type || !row.id_number) {
      throw new ValidationError('Record the ID type and ID number first, then verify', [{ field: 'id_number', message: 'ID number is required before verifying' }]);
    }
    if (row.id_status === 'verified') throw new ConflictError('This ID is already verified');
  } else if (!note || note.trim().length < 5) {
    throw new ValidationError('Write why the ID was rejected (at least 5 characters)', [{ field: 'note', message: 'Reason is required' }]);
  }
  const now = nowPH();
  getDb()
    .prepare('UPDATE residents SET id_status = ?, id_note = ?, verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?')
    .run(decision, note?.trim() || null, user.id, now, now, id);
  audit({ userId: user.id, action: `resident:id_${decision}`, entity: 'resident', entityId: id, details: note ? { note } : undefined });
  // Tell the person on every open case where they are the complainant.
  const openCases = getDb()
    .prepare(
      `SELECT DISTINCT i.id FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
       WHERE x.resident_id = ? AND x.party_role = 'complainant' AND i.voided_at IS NULL AND i.status IN ('filed', 'under_mediation')`,
    )
    .all(id);
  for (const c of openCases) notifyParties(c.id, `id_${decision}`, { note }, user, { onlyResidentId: id });
  return view(findRow(id), user);
}

/**
 * Link the parties of a blotter entry to resident records before they are saved.
 *   - resident_id given: the record must exist; blank name, sex, age, address and
 *     contact are filled from it.
 *   - complainant without resident_id: reuse the record with the same name and address,
 *     or start a new one with an unverified ID. Every complainant is tracked.
 * Runs inside the incident transaction.
 */
export function linkParties(parties, user) {
  const db = getDb();
  const now = nowPH();
  const byId = db.prepare('SELECT * FROM residents WHERE id = ?');
  const byName = db.prepare('SELECT * FROM residents WHERE full_name = ? COLLATE NOCASE');
  const insert = db.prepare(
    `INSERT INTO residents (full_name, sex, contact_no, address, purok_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  return parties.map((party, index) => {
    if (party.resident_id) {
      const r = byId.get(party.resident_id);
      if (!r) {
        throw new ValidationError(`Person ${index + 1}: the chosen resident record does not exist`, [
          { field: `parties[${index}].resident_id`, message: 'Resident record not found' },
        ]);
      }
      return {
        ...party,
        full_name: r.full_name,
        sex: party.sex ?? r.sex,
        age: party.age ?? ageFrom(r.birthdate),
        address: party.address ?? r.address,
        contact_no: party.contact_no ?? r.contact_no,
      };
    }
    if (party.party_role !== 'complainant') return { ...party, resident_id: null };
    const name = party.full_name.trim().replace(/\s+/g, ' ');
    const match = byName.all(name).find((r) => normalName(r.address) === normalName(party.address));
    if (match) return { ...party, resident_id: match.id };
    const id = insert.run(name, party.sex, party.contact_no, party.address, purokFromAddress(party.address), user.id, now, now).lastInsertRowid;
    audit({ userId: user.id, action: 'resident:create', entity: 'resident', entityId: id, details: { from: 'blotter entry' } });
    return { ...party, resident_id: id };
  });
}

/**
 * Give a party of a blotter entry (usually a respondent) a resident record, so their email
 * and consent can be kept: the same name and address reuse an existing record.
 */
export function residentForParty(incidentId, partyId, user) {
  const db = getDb();
  const party = db.prepare('SELECT * FROM incident_parties WHERE id = ? AND incident_id = ?').get(partyId, incidentId);
  if (!party) throw new NotFoundError('Party');
  if (party.resident_id) return { id: party.resident_id, created: false };
  if (party.party_role === 'witness') throw new ValidationError('Witnesses do not get case updates');
  const name = party.full_name.trim().replace(/\s+/g, ' ');
  const match = db.prepare('SELECT * FROM residents WHERE full_name = ? COLLATE NOCASE').all(name).find((r) => normalName(r.address) === normalName(party.address));
  const now = nowPH();
  const id = match?.id ?? db
    .prepare('INSERT INTO residents (full_name, sex, contact_no, address, purok_id, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(name, party.sex, party.contact_no, party.address, purokFromAddress(party.address), user.id, now, now).lastInsertRowid;
  db.prepare('UPDATE incident_parties SET resident_id = ? WHERE id = ?').run(id, partyId);
  if (!match) audit({ userId: user.id, action: 'resident:create', entity: 'resident', entityId: id, details: { from: `${party.party_role} on a blotter entry` } });
  audit({ userId: user.id, action: 'incident:link_resident', entity: 'incident', entityId: incidentId, details: { party_id: partyId, resident_id: id } });
  return { id: Number(id), created: !match };
}

/**
 * Add or change the email (and consent) of a complainant or respondent right from the
 * blotter entry: makes their resident record first if they have none. Only these two
 * fields change, so a record missing other details (like the purok) can still be saved.
 */
export function setPartyEmail(incidentId, partyId, { email, notify_ok: notifyOk }, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain can add an email');
  const { id } = residentForParty(incidentId, partyId, user);
  const row = findRow(id);
  const consentChange = Boolean(notifyOk) === Boolean(row.notify_ok) ? null : notifyOk ? 'given' : 'withdrawn';
  const now = nowPH();
  getDb()
    .prepare(
      `UPDATE residents SET email = @email, notify_ok = @notify_ok, updated_at = @now
         ${consentChange ? ', consent_at = @consent_at, consent_by = @consent_by' : ''} WHERE id = @id`,
    )
    .run({
      email, notify_ok: notifyOk ? 1 : 0, now, id,
      ...(consentChange ? { consent_at: consentChange === 'given' ? now : null, consent_by: consentChange === 'given' ? user.id : null } : {}),
    });
  audit({ userId: user.id, action: 'resident:update', entity: 'resident', entityId: id, details: { email: true } });
  if (consentChange) audit({ userId: user.id, action: `resident:consent_${consentChange}`, entity: 'resident', entityId: id });
  return { resident_id: id, email, notify_ok: Boolean(notifyOk) };
}

/** Complainants of an entry whose ID is not yet verified ([] when the case may move on). */
export function unverifiedComplainants(incidentId) {
  return getDb()
    .prepare(
      `SELECT x.full_name, r.id AS resident_id, r.id_status FROM incident_parties x
       LEFT JOIN residents r ON r.id = x.resident_id
       WHERE x.incident_id = ? AND x.party_role = 'complainant' AND (r.id IS NULL OR r.id_status != 'verified')`,
    )
    .all(incidentId);
}

/** Throws 409 while any complainant's ID is not verified. */
export function assertComplainantsVerified(incidentId, action = 'This step') {
  const waiting = unverifiedComplainants(incidentId);
  if (!waiting.length) return;
  const names = waiting.map((w) => w.full_name).join(', ');
  throw new AppError(
    `${action} is on hold: the complainant's ID (${names}) is not yet verified. The secretary or captain verifies it in Residents first.`,
    409,
    waiting.map((w) => ({ field: 'resident_id', message: `${w.full_name}: ${idStatusLabel(w.id_status ?? 'unverified')}`, resident_id: w.resident_id })),
  );
}


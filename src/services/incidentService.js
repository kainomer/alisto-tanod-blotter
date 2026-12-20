// Incident blotter: database operations plus rule checks.
import { getDb, transaction } from '../db/index.js';
import { AppError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { blotterNumber } from '../utils/codes.js';
import { addMinutes, nowPH } from '../utils/dates.js';
import {
  allowedNextStatuses,
  canEditIncident,
  canSeePersonalDetails,
  canVoidIncident,
  categoryLabel,
  checkTransition,
  HEARING_STATUSES,
  kpDeadline,
  kpSummary,
  REPUDIATION_DAYS,
  statusLabel,
  daysLeft,
} from './incidentRules.js';
import { ROLES } from './roles.js';
import { audit } from './auditService.js';
import { notifyComplainants, updatesForIncident } from './notificationService.js';
import { assertComplainantsVerified, linkParties, NEEDS_VERIFIED_ID, unverifiedComplainants } from './residentService.js';

const LIST_SELECT = `
  SELECT i.id, i.blotter_no, i.category, i.title, i.incident_at, i.status, i.purok_id, i.location_detail,
         i.lat, i.lng, i.recorded_by, i.created_at, i.updated_at, i.voided_at, i.kp_stage, i.kp_started_at, i.kp_extended,
         p.name AS purok_name, u.full_name AS recorded_by_name,
         (SELECT full_name FROM incident_parties x WHERE x.incident_id = i.id AND x.party_role = 'complainant'
            ORDER BY x.id LIMIT 1) AS complainant_name,
         (SELECT COUNT(*) FROM incident_parties x WHERE x.incident_id = i.id) AS party_count
  FROM incidents i
  JOIN puroks p ON p.id = i.purok_id
  JOIN users u ON u.id = i.recorded_by`;

const withLabels = (row) => ({ ...row, category_label: categoryLabel(row.category), status_label: statusLabel(row.status) });

const isOffice = (user) => user?.role === ROLES.SECRETARY || user?.role === ROLES.CAPTAIN;

/** Build the WHERE clause for search: date range, purok, category, status, text, "mine". */
export function buildIncidentFilter(filters = {}, user = null) {
  const where = [];
  const params = {};
  // Voided entries stay in the database but are hidden unless the office asks for them.
  if (filters.voided === 'true' && isOffice(user)) where.push('i.voided_at IS NOT NULL');
  else where.push('i.voided_at IS NULL');
  if (filters.from) {
    where.push('i.incident_at >= @from');
    params.from = `${filters.from} 00:00`;
  }
  if (filters.to) {
    where.push('i.incident_at <= @to');
    params.to = `${filters.to} 23:59`;
  }
  if (filters.purok_id) {
    where.push('i.purok_id = @purok_id');
    params.purok_id = filters.purok_id;
  }
  if (filters.category) {
    where.push('i.category = @category');
    params.category = filters.category;
  }
  if (filters.status === 'open') {
    // open = still being handled: filed or under mediation
    where.push("i.status IN ('filed', 'under_mediation')");
  } else if (filters.status) {
    where.push('i.status = @status');
    params.status = filters.status;
  }
  if (filters.q) {
    where.push(`(i.blotter_no LIKE @q OR i.title LIKE @q OR i.narrative LIKE @q OR i.location_detail LIKE @q
      OR EXISTS (SELECT 1 FROM incident_parties x WHERE x.incident_id = i.id AND x.full_name LIKE @q))`);
    params.q = `%${filters.q}%`;
  }
  if (filters.mine && user) {
    where.push('i.recorded_by = @me');
    params.me = user.id;
  }
  return { sql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

export function listIncidents(filters = {}, user = null) {
  const { page = 1, limit = 20 } = filters;
  const { sql, params } = buildIncidentFilter(filters, user);
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM incidents i ${sql}`).get(params).n;
  const data = db
    .prepare(`${LIST_SELECT} ${sql} ORDER BY i.incident_at DESC, i.id DESC LIMIT @limit OFFSET @offset`)
    .all({ ...params, limit, offset: (page - 1) * limit })
    .map(withLabels);
  return { data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

/** All matching incidents without paging (map and exports). */
export function listAllIncidents(filters = {}) {
  const { sql, params } = buildIncidentFilter(filters);
  return getDb().prepare(`${LIST_SELECT} ${sql} ORDER BY i.incident_at`).all(params).map(withLabels);
}

function findIncident(id) {
  return getDb()
    .prepare(
      `SELECT i.*, p.name AS purok_name, p.code AS purok_code, u.full_name AS recorded_by_name,
              s.shift_code AS patrol_shift_code, vu.full_name AS voided_by_name, cu.full_name AS cfa_issued_by_name
       FROM incidents i
       JOIN puroks p ON p.id = i.purok_id
       JOIN users u ON u.id = i.recorded_by
       LEFT JOIN patrol_shifts s ON s.id = i.patrol_shift_id
       LEFT JOIN users vu ON vu.id = i.voided_by
       LEFT JOIN users cu ON cu.id = i.cfa_issued_by
       WHERE i.id = ?`,
    )
    .get(id);
}

/** Remove personal details a tanod does not need for entries recorded by someone else (RA 10173). */
function maskParty(party) {
  return { ...party, age: null, sex: null, address: null, contact_no: null, masked: true };
}

/** Full blotter entry with parties, status history and what the current user may do. */
export function getIncident(id, user) {
  const incident = findIncident(id);
  if (!incident) throw new NotFoundError('Blotter entry');
  const db = getDb();
  const showDetails = canSeePersonalDetails(incident, user);
  const parties = db
    .prepare(
      `SELECT x.*, r.id_status AS resident_id_status FROM incident_parties x LEFT JOIN residents r ON r.id = x.resident_id
       WHERE x.incident_id = ? ORDER BY CASE x.party_role WHEN 'complainant' THEN 0 WHEN 'respondent' THEN 1 ELSE 2 END, x.id`,
    )
    .all(id)
    .map((p) => (showDetails ? p : maskParty(p)));
  const history = db
    .prepare(
      `SELECT h.*, u.full_name AS changed_by_name, u.role AS changed_by_role
       FROM incident_status_history h JOIN users u ON u.id = h.changed_by
       WHERE h.incident_id = ? ORDER BY h.changed_at, h.id`,
    )
    .all(id)
    .map((h) => ({ ...h, from_label: h.from_status ? statusLabel(h.from_status) : null, to_label: statusLabel(h.to_status) }));
  const hearings = db
    .prepare(
      `SELECT h.*, u.full_name AS created_by_name FROM hearings h JOIN users u ON u.id = h.created_by
       WHERE h.incident_id = ? ORDER BY h.scheduled_at, h.id`,
    )
    .all(id)
    .map((h) => ({ ...h, status_label: HEARING_STATUSES.find((x) => x.value === h.status)?.label ?? h.status }));
  const now = nowPH();
  const settlements = db
    .prepare(
      `SELECT st.*, u.full_name AS recorded_by_name FROM settlements st JOIN users u ON u.id = st.recorded_by
       WHERE st.incident_id = ? ORDER BY st.agreed_at, st.id`,
    )
    .all(id)
    .map((st) => ({ ...st, can_repudiate: !st.repudiated_at && st.repudiation_until >= now }));
  const attachments = showDetails
    ? db
        .prepare(
          `SELECT a.id, a.file_name, a.mime, a.size, a.caption, a.uploaded_at, u.full_name AS uploaded_by_name
           FROM attachments a JOIN users u ON u.id = a.uploaded_by WHERE a.incident_id = ? ORDER BY a.id`,
        )
        .all(id)
    : [];
  const office = isOffice(user);
  const live = !incident.voided_at;
  // Identity check: the case waits while a complainant's ID is not verified.
  const waitingIds = unverifiedComplainants(id);
  const idHold = live && waitingIds.length > 0;
  const nextStatuses = live ? allowedNextStatuses(incident.status, user?.role).map((s) => ({ ...s, needsVerifiedId: idHold && NEEDS_VERIFIED_ID.includes(s.value) })) : [];
  return {
    ...withLabels(incident),
    parties,
    history,
    hearings,
    settlements,
    attachments,
    kp: kpSummary(incident, now),
    personal_details_hidden: !showDetails,
    // Case updates for the complainants (office only: it lists their contact details).
    complainant_updates: office ? updatesForIncident(id, user) : undefined,
    id_check: { on_hold: idHold, waiting: waitingIds.map((w) => ({ full_name: w.full_name, resident_id: w.resident_id, id_status: w.id_status ?? 'unverified' })) },
    permissions: user
      ? {
          canEdit: canEditIncident(incident, user),
          canVoid: live && canVoidIncident(user),
          canDelete: false,
          nextStatuses,
          canManageHearings: live && office && incident.status === 'under_mediation' && !idHold,
          canReferToPangkat: live && office && incident.status === 'under_mediation' && incident.kp_stage === 'mediation',
          canExtend: live && user.role === ROLES.CAPTAIN && incident.status === 'under_mediation' && incident.kp_stage === 'conciliation' && !incident.kp_extended,
          canPrintDocuments: office,
          canAttach: live && showDetails,
          canRemoveAttachment: user.role === ROLES.CAPTAIN,
        }
      : undefined,
  };
}

function assertReferences(data) {
  const db = getDb();
  if (!db.prepare('SELECT 1 FROM puroks WHERE id = ?').get(data.purok_id)) {
    throw new ValidationError('Selected purok does not exist', [{ field: 'purok_id', message: 'Selected purok does not exist' }]);
  }
  if (data.patrol_shift_id && !db.prepare('SELECT 1 FROM patrol_shifts WHERE id = ?').get(data.patrol_shift_id)) {
    throw new ValidationError('Linked patrol shift does not exist', [
      { field: 'patrol_shift_id', message: 'Linked patrol shift does not exist' },
    ]);
  }
}

function insertParties(incidentId, parties, user) {
  const insert = getDb().prepare(
    `INSERT INTO incident_parties (incident_id, party_role, full_name, age, sex, address, contact_no, resident_id)
     VALUES (@incident_id, @party_role, @full_name, @age, @sex, @address, @contact_no, @resident_id)`,
  );
  for (const party of linkParties(parties, user)) insert.run({ ...party, incident_id: incidentId });
}

/** Next sequence number for this year's blotter book. */
export function nextBlotterSequence(year) {
  const row = getDb()
    .prepare(`SELECT blotter_no FROM incidents WHERE blotter_no LIKE ? ORDER BY blotter_no DESC LIMIT 1`)
    .get(`BLT-${year}-%`);
  return row ? Number(row.blotter_no.split('-')[2]) + 1 : 1;
}

export function createIncident(data, user) {
  assertReferences(data);
  const now = nowPH();
  const create = transaction(() => {
    const year = Number(data.incident_at.slice(0, 4));
    const blotterNo = blotterNumber(year, nextBlotterSequence(year));
    const info = getDb()
      .prepare(
        `INSERT INTO incidents (blotter_no, category, title, narrative, incident_at, purok_id, location_detail,
           lat, lng, status, action_taken, patrol_shift_id, recorded_by, created_at, updated_at)
         VALUES (@blotter_no, @category, @title, @narrative, @incident_at, @purok_id, @location_detail,
           @lat, @lng, 'filed', @action_taken, @patrol_shift_id, @recorded_by, @now, @now)`,
      )
      .run({ ...data, blotter_no: blotterNo, recorded_by: user.id, now });
    const id = Number(info.lastInsertRowid);
    insertParties(id, data.parties, user);
    getDb()
      .prepare(
        `INSERT INTO incident_status_history (incident_id, from_status, to_status, remarks, changed_by, changed_at)
         VALUES (?, NULL, 'filed', 'Entry recorded in the blotter', ?, ?)`,
      )
      .run(id, user.id, now);
    return { id, blotterNo };
  });
  const { id, blotterNo } = create();
  audit({ userId: user.id, action: 'create', entity: 'incident', entityId: id, details: { blotter_no: blotterNo } });
  return getIncident(id, user);
}

export function updateIncident(id, data, user) {
  const existing = findIncident(id);
  if (!existing) throw new NotFoundError('Blotter entry');
  if (!canEditIncident(existing, user)) {
    throw new ForbiddenError(
      user.role === 'tanod'
        ? 'Tanods can only edit their own entries while the case is still filed'
        : 'Closed cases (settled, endorsed or dismissed) can no longer be edited',
    );
  }
  assertReferences(data);
  transaction(() => {
    getDb()
      .prepare(
        `UPDATE incidents SET category=@category, title=@title, narrative=@narrative, incident_at=@incident_at,
           purok_id=@purok_id, location_detail=@location_detail, lat=@lat, lng=@lng, action_taken=@action_taken,
           patrol_shift_id=@patrol_shift_id, updated_at=@now
         WHERE id=@id`,
      )
      .run({ ...data, id, now: nowPH() });
    getDb().prepare('DELETE FROM incident_parties WHERE incident_id = ?').run(id);
    insertParties(id, data.parties, user);
  })();
  audit({ userId: user.id, action: 'update', entity: 'incident', entityId: id });
  return getIncident(id, user);
}

export function changeIncidentStatus(id, { status, remarks }, user) {
  const existing = findIncident(id);
  if (!existing) throw new NotFoundError('Blotter entry');
  if (existing.voided_at) throw new AppError('This blotter entry was voided and can no longer change', 409);
  const problem = checkTransition(existing.status, status, user.role, remarks ?? '');
  if (problem) throw new AppError(problem.message, problem.status);
  if (NEEDS_VERIFIED_ID.includes(status)) assertComplainantsVerified(id, status === 'under_mediation' ? 'Mediation' : 'This step');
  const now = nowPH();
  const db = getDb();
  // Reopening a settled case = a party repudiated the settlement, allowed only within 10 days.
  const openSettlement =
    existing.status === 'settled' && status === 'under_mediation'
      ? db.prepare('SELECT * FROM settlements WHERE incident_id = ? AND repudiated_at IS NULL ORDER BY id DESC LIMIT 1').get(id)
      : null;
  if (openSettlement && openSettlement.repudiation_until < now) {
    throw new AppError(
      `The ${REPUDIATION_DAYS}-day period to repudiate this settlement ended on ${openSettlement.repudiation_until.slice(0, 10)}. The settlement is now final.`,
      409,
    );
  }
  transaction(() => {
    db.prepare('UPDATE incidents SET status = ?, updated_at = ? WHERE id = ?').run(status, now, id);
    if (remarks && ['settled', 'endorsed_police', 'dismissed', 'cfa_issued'].includes(status)) {
      db.prepare('UPDATE incidents SET action_taken = ? WHERE id = ?').run(remarks, id);
    }
    if (status === 'under_mediation' && existing.status === 'filed') {
      // The Punong Barangay's 15 days start now.
      db.prepare("UPDATE incidents SET kp_stage = 'mediation', kp_started_at = ?, kp_extended = 0 WHERE id = ?").run(now, id);
    }
    if (status === 'settled') {
      db.prepare(
        `INSERT INTO settlements (incident_id, stage, terms, agreed_at, repudiation_until, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, existing.kp_stage ?? 'mediation', remarks, now, addMinutes(now, REPUDIATION_DAYS * 1440), user.id, now);
    }
    if (openSettlement) {
      db.prepare('UPDATE settlements SET repudiated_at = ?, repudiation_reason = ? WHERE id = ?').run(now, remarks, openSettlement.id);
    }
    if (status === 'cfa_issued') {
      const year = now.slice(0, 4);
      const last = db.prepare('SELECT cfa_no FROM incidents WHERE cfa_no LIKE ? ORDER BY cfa_no DESC LIMIT 1').get(`CFA-${year}-%`);
      const seq = last ? Number(last.cfa_no.split('-')[2]) + 1 : 1;
      db.prepare('UPDATE incidents SET cfa_no = ?, cfa_issued_at = ?, cfa_issued_by = ? WHERE id = ?').run(`CFA-${year}-${String(seq).padStart(4, '0')}`, now, user.id, id);
    }
    db.prepare(
      `INSERT INTO incident_status_history (incident_id, from_status, to_status, remarks, changed_by, changed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run(id, existing.status, status, remarks || null, user.id, now);
  })();
  audit({ userId: user.id, action: `status:${status}`, entity: 'incident', entityId: id, details: { from: existing.status } });
  notifyComplainants(id, `status:${status}`, {}, user);
  return getIncident(id, user);
}

/** Void a blotter entry: it stays on record with the reason, but leaves lists, maps and reports. */
export function voidIncident(id, reason, user) {
  if (!canVoidIncident(user)) throw new ForbiddenError('Only the barangay captain can void blotter entries');
  const existing = findIncident(id);
  if (!existing) throw new NotFoundError('Blotter entry');
  if (existing.voided_at) throw new AppError('This blotter entry is already voided', 409);
  const now = nowPH();
  getDb().prepare('UPDATE incidents SET voided_at = ?, voided_by = ?, void_reason = ?, updated_at = ? WHERE id = ?').run(now, user.id, reason, now, id);
  audit({ userId: user.id, action: 'void', entity: 'incident', entityId: id, details: { blotter_no: existing.blotter_no, reason } });
  return getIncident(id, user);
}

function assertMediation(id, user) {
  const incident = findIncident(id);
  if (!incident) throw new NotFoundError('Blotter entry');
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain handles Lupon proceedings');
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  if (incident.status !== 'under_mediation') throw new AppError('Lupon proceedings are only for cases under mediation', 409);
  return incident;
}

function addHistoryNote(id, status, remarks, user, at) {
  getDb()
    .prepare(
      `INSERT INTO incident_status_history (incident_id, from_status, to_status, remarks, changed_by, changed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(id, status, status, remarks, user.id, at);
}

/** Mediation failed: refer the case to the Pangkat ng Tagapagkasundo (a new 15 days start). */
export function referToPangkat(id, remarks, user) {
  const incident = assertMediation(id, user);
  if (incident.kp_stage !== 'mediation') throw new AppError('The case is already with the Pangkat', 409);
  const now = nowPH();
  transaction(() => {
    getDb().prepare("UPDATE incidents SET kp_stage = 'conciliation', kp_started_at = ?, kp_extended = 0, updated_at = ? WHERE id = ?").run(now, now, id);
    addHistoryNote(id, 'under_mediation', `Referred to the Pangkat ng Tagapagkasundo. ${remarks}`.trim(), user, now);
  })();
  audit({ userId: user.id, action: 'kp:conciliation', entity: 'incident', entityId: id });
  return getIncident(id, user);
}

/** The Pangkat may extend its 15 days once by another 15 (captain records it). */
export function extendConciliation(id, remarks, user) {
  const incident = assertMediation(id, user);
  if (user.role !== ROLES.CAPTAIN) throw new ForbiddenError('Only the captain can extend the Pangkat period');
  if (incident.kp_stage !== 'conciliation') throw new AppError('Only the Pangkat stage can be extended', 409);
  if (incident.kp_extended) throw new AppError('The Pangkat period was already extended once', 409);
  const now = nowPH();
  transaction(() => {
    getDb().prepare('UPDATE incidents SET kp_extended = 1, updated_at = ? WHERE id = ?').run(now, id);
    addHistoryNote(id, 'under_mediation', `Pangkat period extended by 15 days. ${remarks}`.trim(), user, now);
  })();
  audit({ userId: user.id, action: 'kp:extend', entity: 'incident', entityId: id });
  return getIncident(id, user);
}

export function createHearing(id, data, user) {
  const incident = assertMediation(id, user);
  assertComplainantsVerified(id, 'Scheduling a hearing');
  const info = getDb()
    .prepare(
      `INSERT INTO hearings (incident_id, stage, scheduled_at, venue, notes, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(id, incident.kp_stage ?? 'mediation', data.scheduled_at, data.venue || 'Barangay Hall', data.notes ?? null, user.id, nowPH());
  audit({ userId: user.id, action: 'hearing:create', entity: 'incident', entityId: id, details: { hearing_id: info.lastInsertRowid, at: data.scheduled_at } });
  notifyComplainants(id, 'hearing', { scheduled_at: data.scheduled_at, venue: data.venue || 'Barangay Hall' }, user);
  return getIncident(id, user);
}

export function updateHearing(id, hearingId, data, user) {
  if (!isOffice(user)) throw new ForbiddenError('Only the secretary or captain handles Lupon proceedings');
  const hearing = getDb().prepare('SELECT * FROM hearings WHERE id = ? AND incident_id = ?').get(hearingId, id);
  if (!hearing) throw new NotFoundError('Hearing');
  getDb()
    .prepare('UPDATE hearings SET status = ?, notes = ?, summons_served_at = ? WHERE id = ?')
    .run(data.status ?? hearing.status, data.notes ?? hearing.notes, data.summons_served_at ?? hearing.summons_served_at, hearingId);
  audit({ userId: user.id, action: `hearing:${data.status ?? 'update'}`, entity: 'incident', entityId: id, details: { hearing_id: hearingId } });
  return getIncident(id, user);
}

export function getHearing(id, hearingId) {
  const hearing = getDb().prepare('SELECT * FROM hearings WHERE id = ? AND incident_id = ?').get(hearingId, id);
  if (!hearing) throw new NotFoundError('Hearing');
  return hearing;
}

/** Cases under mediation with their Lupon deadline, soonest first (dashboard). */
export function listLuponDeadlines(limit = 6) {
  const now = nowPH();
  return getDb()
    .prepare(
      `SELECT i.id, i.blotter_no, i.title, i.kp_stage, i.kp_started_at, i.kp_extended, i.status
       FROM incidents i WHERE i.status = 'under_mediation' AND i.voided_at IS NULL AND i.kp_stage IS NOT NULL`,
    )
    .all()
    .map((i) => {
      const deadline = kpDeadline(i);
      return { id: i.id, blotter_no: i.blotter_no, title: i.title, stage: i.kp_stage, deadline, days_left: daysLeft(deadline, now) };
    })
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, limit);
}

/** Hearings from today onward (dashboard). */
export function listUpcomingHearings(limit = 5) {
  const today = nowPH().slice(0, 10);
  return getDb()
    .prepare(
      `SELECT h.id, h.incident_id, h.scheduled_at, h.venue, h.stage, i.blotter_no, i.title
       FROM hearings h JOIN incidents i ON i.id = h.incident_id
       WHERE h.status = 'scheduled' AND h.scheduled_at >= ? AND i.voided_at IS NULL
       ORDER BY h.scheduled_at LIMIT ?`,
    )
    .all(`${today} 00:00`, limit);
}

/**
 * Person lookup across every blotter entry (secretary and captain): the same name as
 * complainant, respondent or witness in other cases, to spot repeat disputes.
 * Names are matched loosely (case and extra spaces ignored); the office confirms identity.
 */
export function searchPeople(q) {
  const text = String(q ?? '').trim().replace(/\s+/g, ' ');
  if (text.length < 3) throw new ValidationError('Type at least 3 letters of the name');
  const rows = getDb()
    .prepare(
      `SELECT x.full_name, x.party_role, x.age, x.address, i.id AS incident_id, i.blotter_no, i.title, i.incident_at,
              i.status, i.category
       FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
       WHERE i.voided_at IS NULL AND x.full_name LIKE ? COLLATE NOCASE
       ORDER BY i.incident_at DESC LIMIT 300`,
    )
    .all(`%${text}%`);
  const people = new Map();
  for (const r of rows) {
    const key = r.full_name.trim().replace(/\s+/g, ' ').toLowerCase();
    if (!people.has(key)) people.set(key, { name: r.full_name.trim(), counts: { complainant: 0, respondent: 0, witness: 0 }, addresses: new Set(), cases: [] });
    const p = people.get(key);
    p.counts[r.party_role] += 1;
    if (r.address) p.addresses.add(r.address);
    p.cases.push({
      incident_id: r.incident_id, blotter_no: r.blotter_no, title: r.title, incident_at: r.incident_at,
      party_role: r.party_role, status: r.status, status_label: statusLabel(r.status), category_label: categoryLabel(r.category),
    });
  }
  return [...people.values()]
    .map((p) => ({ ...p, addresses: [...p.addresses], total: p.cases.length }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, 50);
}

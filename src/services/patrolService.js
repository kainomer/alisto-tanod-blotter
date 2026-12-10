// Patrol shift log: schedules, members, and timestamped log entries.
import { getDb, transaction } from '../db/index.js';
import { AppError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { shiftCode } from '../utils/codes.js';
import { nowPH } from '../utils/dates.js';
import {
  ENTRY_TYPES,
  SHIFT_TYPES,
  canLogEntry,
  checkShiftTransition,
  entryTimeProblem,
  membersProblem,
  nextShiftStatuses,
  shiftWindow,
  windowsOverlap,
} from './patrolRules.js';
import { ROLES } from './roles.js';
import { audit } from './auditService.js';

const isOfficer = (user) => user.role === ROLES.SECRETARY || user.role === ROLES.CAPTAIN;

function purokNames(route) {
  const ids = route ? route.split(',').map(Number).filter(Boolean) : [];
  if (ids.length === 0) return [];
  const rows = getDb()
    .prepare(`SELECT id, name FROM puroks WHERE id IN (${ids.map(() => '?').join(',')})`)
    .all(...ids);
  return ids.map((id) => rows.find((r) => r.id === id)).filter(Boolean);
}

export function listShifts({ from, to, status, mine, page = 1, limit = 20 } = {}, user = null) {
  const where = [];
  const params = {};
  if (from) {
    where.push('s.shift_date >= @from');
    params.from = from;
  }
  if (to) {
    where.push('s.shift_date <= @to');
    params.to = to;
  }
  if (status) {
    where.push('s.status = @status');
    params.status = status;
  }
  if (mine && user) {
    where.push('EXISTS (SELECT 1 FROM patrol_members m WHERE m.shift_id = s.id AND m.user_id = @me)');
    params.me = user.id;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM patrol_shifts s ${whereSql}`).get(params).n;
  const data = db
    .prepare(
      `SELECT s.*, u.full_name AS leader_name,
         (SELECT COUNT(*) FROM patrol_members m WHERE m.shift_id = s.id) AS member_count,
         (SELECT COUNT(*) FROM patrol_entries e WHERE e.shift_id = s.id) AS entry_count
       FROM patrol_shifts s JOIN users u ON u.id = s.leader_id
       ${whereSql}
       ORDER BY s.starts_at DESC, s.id DESC LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit, offset: (page - 1) * limit })
    .map((s) => ({ ...s, shift_label: SHIFT_TYPES[s.shift_type].label, route_puroks: purokNames(s.route) }));
  return { data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

function findShift(id) {
  const shift = getDb()
    .prepare(
      `SELECT s.*, u.full_name AS leader_name, c.full_name AS created_by_name
       FROM patrol_shifts s JOIN users u ON u.id = s.leader_id JOIN users c ON c.id = s.created_by
       WHERE s.id = ?`,
    )
    .get(id);
  if (!shift) return null;
  const members = getDb()
    .prepare(
      `SELECT u.id, u.full_name, u.badge_no, u.phone FROM patrol_members m JOIN users u ON u.id = m.user_id
       WHERE m.shift_id = ? ORDER BY u.full_name`,
    )
    .all(id);
  return { ...shift, members, memberIds: members.map((m) => m.id) };
}

export function getShift(id, user) {
  const shift = findShift(id);
  if (!shift) throw new NotFoundError('Patrol shift');
  const entries = getDb()
    .prepare(
      `SELECT e.*, p.name AS purok_name, u.full_name AS logged_by_name, i.blotter_no
       FROM patrol_entries e JOIN puroks p ON p.id = e.purok_id JOIN users u ON u.id = e.logged_by
       LEFT JOIN incidents i ON i.id = e.incident_id
       WHERE e.shift_id = ? ORDER BY e.logged_at, e.id`,
    )
    .all(id)
    .map((e) => ({ ...e, entry_label: ENTRY_TYPES.find((t) => t.value === e.entry_type)?.label ?? e.entry_type }));
  const { memberIds, ...rest } = shift;
  const isMember = memberIds.includes(user?.id);
  return {
    ...rest,
    shift_label: SHIFT_TYPES[shift.shift_type].label,
    shift_window: SHIFT_TYPES[shift.shift_type].window,
    route_puroks: purokNames(shift.route),
    entries,
    permissions: user
      ? {
          canEdit: shift.status === 'scheduled' && (isOfficer(user) || shift.created_by === user.id),
          canDelete: isOfficer(user),
          canLog: canLogEntry(shift, user),
          nextStatuses: nextShiftStatuses(shift.status).filter(
            (to) => checkShiftTransition(shift, to, user, Math.max(1, entries.length)) === null,
          ),
          isMember,
        }
      : undefined,
  };
}

/** Validate people on the patrol: active tanods, not already on an overlapping patrol. */
function assertMembers(data, window, exceptShiftId = 0) {
  const problem = membersProblem(data.member_ids, data.leader_id);
  if (problem) throw new ValidationError(problem, [{ field: 'member_ids', message: problem }]);
  const db = getDb();
  const placeholders = data.member_ids.map(() => '?').join(',');
  const active = db
    .prepare(`SELECT id, full_name FROM users WHERE role = 'tanod' AND status = 'active' AND id IN (${placeholders})`)
    .all(...data.member_ids);
  if (active.length !== data.member_ids.length) {
    throw new ValidationError('Every patrol member must be an active tanod', [
      { field: 'member_ids', message: 'Every patrol member must be an active tanod' },
    ]);
  }
  const busy = db
    .prepare(
      `SELECT s.shift_code, s.starts_at, s.ends_at, u.full_name
       FROM patrol_shifts s JOIN patrol_members m ON m.shift_id = s.id JOIN users u ON u.id = m.user_id
       WHERE m.user_id IN (${placeholders}) AND s.id <> ? AND s.status IN ('scheduled', 'ongoing')`,
    )
    .all(...data.member_ids, exceptShiftId)
    .find((s) => windowsOverlap(s, window));
  if (busy) throw new ConflictError(`${busy.full_name} is already on patrol ${busy.shift_code} at that time`);
}

function assertRoute(route) {
  if (route.length === 0) return;
  const found = getDb()
    .prepare(`SELECT COUNT(*) AS n FROM puroks WHERE id IN (${route.map(() => '?').join(',')})`)
    .get(...route).n;
  if (found !== new Set(route).size) {
    throw new ValidationError('Route has a purok that does not exist', [{ field: 'route', message: 'Route has a purok that does not exist' }]);
  }
}

function saveMembers(shiftId, memberIds) {
  const db = getDb();
  db.prepare('DELETE FROM patrol_members WHERE shift_id = ?').run(shiftId);
  const insert = db.prepare('INSERT INTO patrol_members (shift_id, user_id) VALUES (?, ?)');
  for (const memberId of memberIds) insert.run(shiftId, memberId);
}

export function createShift(data, user) {
  if (user.role === ROLES.TANOD && !data.member_ids.includes(user.id)) {
    throw new ForbiddenError('Tanods can only schedule patrols that they are part of');
  }
  const window = shiftWindow(data.shift_date, data.shift_type);
  assertMembers(data, window);
  assertRoute(data.route);
  const id = transaction(() => {
    const now = nowPH();
    const info = getDb()
      .prepare(
        `INSERT INTO patrol_shifts (shift_code, shift_date, shift_type, starts_at, ends_at, leader_id, route, status,
           remarks, created_by, created_at, updated_at)
         VALUES (@code, @shift_date, @shift_type, @starts_at, @ends_at, @leader_id, @route, 'scheduled', @remarks,
           @created_by, @now, @now)`,
      )
      .run({
        ...data,
        ...window,
        code: shiftCode(data.shift_date, data.shift_type),
        route: data.route.join(','),
        created_by: user.id,
        now,
      });
    const shiftId = Number(info.lastInsertRowid);
    saveMembers(shiftId, data.member_ids);
    return shiftId;
  })();
  audit({ userId: user.id, action: 'create', entity: 'patrol', entityId: id });
  return getShift(id, user);
}

export function updateShift(id, data, user) {
  const shift = findShift(id);
  if (!shift) throw new NotFoundError('Patrol shift');
  if (shift.status !== 'scheduled') throw new ConflictError('Only scheduled patrols can be edited');
  if (!isOfficer(user) && shift.created_by !== user.id) throw new ForbiddenError('You can only edit patrols you scheduled');
  const window = shiftWindow(data.shift_date, data.shift_type);
  assertMembers(data, window, id);
  assertRoute(data.route);
  transaction(() => {
    getDb()
      .prepare(
        `UPDATE patrol_shifts SET shift_date=@shift_date, shift_type=@shift_type, starts_at=@starts_at, ends_at=@ends_at,
           leader_id=@leader_id, route=@route, remarks=@remarks, updated_at=@now WHERE id=@id`,
      )
      .run({ ...data, ...window, route: data.route.join(','), id, now: nowPH() });
    saveMembers(id, data.member_ids);
  })();
  audit({ userId: user.id, action: 'update', entity: 'patrol', entityId: id });
  return getShift(id, user);
}

export function changeShiftStatus(id, { status, remarks }, user) {
  const shift = findShift(id);
  if (!shift) throw new NotFoundError('Patrol shift');
  const entryCount = getDb().prepare('SELECT COUNT(*) AS n FROM patrol_entries WHERE shift_id = ?').get(id).n;
  const problem = checkShiftTransition(shift, status, user, entryCount);
  if (problem) throw new AppError(problem.message, problem.status);
  const now = nowPH();
  const sets = { ongoing: 'started_at = @now', completed: 'ended_at = @now', cancelled: 'ended_at = NULL' };
  getDb()
    .prepare(
      `UPDATE patrol_shifts SET status = @status, ${sets[status]}, remarks = COALESCE(@remarks, remarks), updated_at = @now
       WHERE id = @id`,
    )
    .run({ id, status, now, remarks: remarks || null });
  audit({ userId: user.id, action: `status:${status}`, entity: 'patrol', entityId: id });
  return getShift(id, user);
}

export function deleteShift(id, user) {
  if (!isOfficer(user)) throw new ForbiddenError('Only the secretary or captain can delete patrol records');
  const shift = findShift(id);
  if (!shift) throw new NotFoundError('Patrol shift');
  getDb().prepare('DELETE FROM patrol_shifts WHERE id = ?').run(id);
  audit({ userId: user.id, action: 'delete', entity: 'patrol', entityId: id, details: { shift_code: shift.shift_code } });
}

export function addEntry(shiftId, data, user) {
  const shift = findShift(shiftId);
  if (!shift) throw new NotFoundError('Patrol shift');
  if (shift.status !== 'ongoing') throw new ConflictError('Start the patrol before adding log entries');
  if (!canLogEntry(shift, user)) throw new ForbiddenError('Only members of this patrol can add log entries');
  const loggedAt = data.logged_at ?? nowPH();
  const timeProblem = entryTimeProblem(shift, loggedAt);
  if (timeProblem) throw new ValidationError(timeProblem, [{ field: 'logged_at', message: timeProblem }]);
  const db = getDb();
  if (!db.prepare('SELECT 1 FROM puroks WHERE id = ?').get(data.purok_id)) {
    throw new ValidationError('Selected purok does not exist', [{ field: 'purok_id', message: 'Selected purok does not exist' }]);
  }
  if (data.incident_id && !db.prepare('SELECT 1 FROM incidents WHERE id = ?').get(data.incident_id)) {
    throw new ValidationError('Linked blotter entry does not exist', [{ field: 'incident_id', message: 'Linked blotter entry does not exist' }]);
  }
  const info = db
    .prepare(
      `INSERT INTO patrol_entries (shift_id, logged_at, purok_id, entry_type, observation, incident_id, logged_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(shiftId, loggedAt, data.purok_id, data.entry_type, data.observation, data.incident_id ?? null, user.id, nowPH());
  audit({ userId: user.id, action: 'log-entry', entity: 'patrol', entityId: shiftId });
  return db
    .prepare(
      `SELECT e.*, p.name AS purok_name, u.full_name AS logged_by_name FROM patrol_entries e
       JOIN puroks p ON p.id = e.purok_id JOIN users u ON u.id = e.logged_by WHERE e.id = ?`,
    )
    .get(Number(info.lastInsertRowid));
}

export function deleteEntry(shiftId, entryId, user) {
  const entry = getDb().prepare('SELECT * FROM patrol_entries WHERE id = ? AND shift_id = ?').get(entryId, shiftId);
  if (!entry) throw new NotFoundError('Log entry');
  if (!isOfficer(user) && entry.logged_by !== user.id) throw new ForbiddenError('You can only remove your own log entries');
  const shift = findShift(shiftId);
  if (shift.status === 'completed' && !isOfficer(user)) throw new ConflictError('This patrol is already completed');
  getDb().prepare('DELETE FROM patrol_entries WHERE id = ?').run(entryId);
  audit({ userId: user.id, action: 'delete-entry', entity: 'patrol', entityId: shiftId });
}

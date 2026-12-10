// User accounts: register, log in, and user management for the captain.
import { getDb } from '../db/index.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { AuthError, ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../utils/errors.js';
import { ROLES } from './roles.js';
import { audit } from './auditService.js';
import { revokeUserSessions } from './sessionService.js';
import { nowPH } from '../utils/dates.js';

const DUMMY_HASH = `scrypt$${'0'.repeat(32)}$${'0'.repeat(128)}`;

const USER_COLUMNS = `u.id, u.full_name, u.username, u.email, u.phone, u.role, u.badge_no, u.purok_id,
  u.status, u.last_login_at, u.created_at, u.updated_at, p.name AS purok_name`;

/** Remove the password hash before a user object leaves the server. */
export function publicUser(row) {
  if (!row) return null;
  const { password_hash: _hidden, ...safe } = row;
  return safe;
}

function findRaw(where, value) {
  return getDb()
    .prepare(`SELECT u.*, p.name AS purok_name FROM users u LEFT JOIN puroks p ON p.id = u.purok_id WHERE ${where}`)
    .get(value);
}

export function getUserById(id) {
  const user = findRaw('u.id = ?', id);
  if (!user) throw new NotFoundError('User');
  return publicUser(user);
}

export function listUsers({ role, status, q, page = 1, limit = 25 } = {}) {
  const where = [];
  const params = {};
  if (role) {
    where.push('u.role = @role');
    params.role = role;
  }
  if (status) {
    where.push('u.status = @status');
    params.status = status;
  }
  if (q) {
    where.push('(u.full_name LIKE @q OR u.username LIKE @q OR u.badge_no LIKE @q OR u.email LIKE @q)');
    params.q = `%${q}%`;
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM users u ${whereSql}`).get(params).n;
  const data = db
    .prepare(
      `SELECT ${USER_COLUMNS} FROM users u LEFT JOIN puroks p ON p.id = u.purok_id ${whereSql}
       ORDER BY CASE u.status WHEN 'pending' THEN 0 ELSE 1 END, u.role, u.full_name
       LIMIT @limit OFFSET @offset`,
    )
    .all({ ...params, limit, offset: (page - 1) * limit });
  return { data, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

/** Active tanods (for patrol member pickers). */
export function listActiveTanods() {
  return getDb()
    .prepare(
      `SELECT ${USER_COLUMNS} FROM users u LEFT JOIN puroks p ON p.id = u.purok_id
       WHERE u.role = 'tanod' AND u.status = 'active' ORDER BY u.full_name`,
    )
    .all();
}

function assertUnique({ username, email, badge_no }, exceptId = 0) {
  const db = getDb();
  if (db.prepare('SELECT 1 FROM users WHERE username = ? AND id <> ?').get(username, exceptId)) {
    throw new ConflictError('That username is already taken');
  }
  if (email && db.prepare('SELECT 1 FROM users WHERE email = ? AND id <> ?').get(email, exceptId)) {
    throw new ConflictError('That email is already registered');
  }
  if (badge_no && db.prepare('SELECT 1 FROM users WHERE badge_no = ? AND id <> ?').get(badge_no, exceptId)) {
    throw new ConflictError('That badge number is already assigned');
  }
}

function assertPurok(purokId) {
  if (purokId && !getDb().prepare('SELECT 1 FROM puroks WHERE id = ?').get(purokId)) {
    throw new ValidationError('Selected purok does not exist', [{ field: 'purok_id', message: 'Selected purok does not exist' }]);
  }
}

/** Next tanod badge number, e.g. BLS-T-021. */
export function nextBadgeNo() {
  const row = getDb()
    .prepare(`SELECT badge_no FROM users WHERE badge_no LIKE 'BLS-T-%' ORDER BY badge_no DESC LIMIT 1`)
    .get();
  const last = row ? Number(row.badge_no.slice(6)) : 0;
  return `BLS-T-${String(last + 1).padStart(3, '0')}`;
}

async function insertUser(data, status) {
  assertUnique(data);
  assertPurok(data.purok_id);
  const passwordHash = await hashPassword(data.password);
  const badge = data.role === ROLES.TANOD ? data.badge_no || nextBadgeNo() : data.badge_no || null;
  const info = getDb()
    .prepare(
      `INSERT INTO users (full_name, username, email, phone, role, badge_no, purok_id, status, password_hash)
       VALUES (@full_name, @username, @email, @phone, @role, @badge_no, @purok_id, @status, @password_hash)`,
    )
    .run({
      full_name: data.full_name,
      username: data.username,
      email: data.email ?? null,
      phone: data.phone ?? null,
      role: data.role,
      badge_no: badge,
      purok_id: data.purok_id ?? null,
      status,
      password_hash: passwordHash,
    });
  return getUserById(Number(info.lastInsertRowid));
}

/** Public sign-up: always a tanod, always pending until the captain approves. */
export async function registerTanod(data) {
  const user = await insertUser({ ...data, role: ROLES.TANOD }, 'pending');
  audit({ userId: user.id, action: 'register', entity: 'user', entityId: user.id });
  return user;
}

/** Captain creates an account directly (active immediately). */
export async function createUser(data, actor) {
  const user = await insertUser(data, data.status ?? 'active');
  audit({ userId: actor.id, action: 'create', entity: 'user', entityId: user.id, details: { role: user.role } });
  return user;
}

function activeCaptainCount() {
  return getDb().prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'captain' AND status = 'active'`).get().n;
}

export async function updateUser(id, data, actor) {
  const existing = findRaw('u.id = ?', id);
  if (!existing) throw new NotFoundError('User');
  if (id === actor.id && data.role !== existing.role) throw new ConflictError('You cannot change your own role');
  if (existing.role === ROLES.CAPTAIN && data.role !== ROLES.CAPTAIN && activeCaptainCount() <= 1) {
    throw new ConflictError('The system needs at least one active captain');
  }
  assertUnique(data, id);
  assertPurok(data.purok_id);
  const passwordHash = data.password ? await hashPassword(data.password) : existing.password_hash;
  getDb()
    .prepare(
      `UPDATE users SET full_name=@full_name, username=@username, email=@email, phone=@phone, role=@role,
       badge_no=@badge_no, purok_id=@purok_id, password_hash=@password_hash, updated_at=@now WHERE id=@id`,
    )
    .run({
      id,
      full_name: data.full_name,
      username: data.username,
      email: data.email ?? null,
      phone: data.phone ?? null,
      role: data.role,
      badge_no: data.badge_no ?? existing.badge_no,
      purok_id: data.purok_id ?? null,
      password_hash: passwordHash,
      now: nowPH(),
    });
  // A password reset by the captain logs that person out everywhere.
  if (data.password) revokeUserSessions(id);
  audit({ userId: actor.id, action: data.password ? 'update+password_reset' : 'update', entity: 'user', entityId: id });
  return getUserById(id);
}

export function setUserStatus(id, status, actor) {
  const existing = findRaw('u.id = ?', id);
  if (!existing) throw new NotFoundError('User');
  if (id === actor.id) throw new ConflictError('You cannot change your own account status');
  if (existing.role === ROLES.CAPTAIN && status !== 'active' && activeCaptainCount() <= 1) {
    throw new ConflictError('The system needs at least one active captain');
  }
  getDb().prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, nowPH(), id);
  if (status !== 'active') revokeUserSessions(id);
  const action = existing.status === 'pending' && status === 'active' ? 'approve' : `status:${status}`;
  audit({ userId: actor.id, action, entity: 'user', entityId: id });
  return getUserById(id);
}

export function deleteUser(id, actor) {
  const existing = findRaw('u.id = ?', id);
  if (!existing) throw new NotFoundError('User');
  if (id === actor.id) throw new ConflictError('You cannot delete your own account');
  const db = getDb();
  const hasRecords =
    db.prepare('SELECT 1 FROM incidents WHERE recorded_by = ? LIMIT 1').get(id) ||
    db.prepare('SELECT 1 FROM patrol_shifts WHERE leader_id = ? OR created_by = ? LIMIT 1').get(id, id) ||
    db.prepare('SELECT 1 FROM patrol_entries WHERE logged_by = ? LIMIT 1').get(id) ||
    db.prepare('SELECT 1 FROM incident_status_history WHERE changed_by = ? LIMIT 1').get(id);
  if (hasRecords) {
    throw new ConflictError('This user has blotter or patrol records. Disable the account instead of deleting it.');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(id);
  audit({ userId: actor.id, action: 'delete', entity: 'user', entityId: id, details: { username: existing.username } });
}

/** Check a username and password. Throws 401 for bad credentials, 403 for pending/disabled. */
/** A user changes their own password; the current one must be right. */
export async function changeOwnPassword(user, currentPassword, newPassword) {
  const row = findRaw('u.id = ?', user.id);
  if (!row || !(await verifyPassword(currentPassword, row.password_hash))) {
    throw new ValidationError('Current password is wrong', [{ field: 'current_password', message: 'Current password is wrong' }]);
  }
  if (await verifyPassword(newPassword, row.password_hash)) {
    throw new ValidationError('Choose a password different from the current one', [{ field: 'password', message: 'Choose a password different from the current one' }]);
  }
  getDb().prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(await hashPassword(newPassword), nowPH(), user.id);
  audit({ userId: user.id, action: 'password_change', entity: 'user', entityId: user.id });
}

export async function authenticate(username, password) {
  const user = findRaw('u.username = ?', username);
  // Always run a hash comparison so a wrong username takes as long as a wrong password.
  const ok = await verifyPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) throw new AuthError('Wrong username or password');
  if (user.status === 'pending') throw new ForbiddenError('Your account is waiting for the barangay captain to approve it');
  if (user.status === 'disabled') throw new ForbiddenError('This account has been disabled. Please contact the barangay hall.');
  getDb().prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowPH(), user.id);
  audit({ userId: user.id, action: 'login', entity: 'user', entityId: user.id });
  return publicUser(user);
}

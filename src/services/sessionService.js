// Server-side login sessions. The cookie carries a signed token with a random session id;
// the session row decides whether it is still valid. Logging out, changing the password
// or disabling an account revokes the rows, so a copied cookie stops working right away
// instead of staying valid until the token expires.
import crypto from 'node:crypto';
import { getDb } from '../db/index.js';
import { addMinutes, nowPH } from '../utils/dates.js';
import { createToken, SESSION_TTL_SECONDS } from '../utils/token.js';

export function createSession(user, req) {
  const id = crypto.randomBytes(24).toString('hex');
  const now = nowPH();
  getDb()
    .prepare('INSERT INTO sessions (id, user_id, created_at, expires_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
    .run(id, user.id, now, addMinutes(now, SESSION_TTL_SECONDS / 60), req.ip ?? null, String(req.get('user-agent') ?? '').slice(0, 200));
  // Old rows are not needed once they have expired.
  getDb().prepare('DELETE FROM sessions WHERE expires_at < ?').run(addMinutes(now, -7 * 1440));
  return { id, token: createToken({ sid: id, uid: user.id, role: user.role }) };
}

/** True when the session exists, belongs to the user and is neither revoked nor expired. */
export function isSessionActive(sid, userId) {
  if (typeof sid !== 'string') return false;
  const row = getDb().prepare('SELECT user_id, expires_at, revoked_at FROM sessions WHERE id = ?').get(sid);
  return Boolean(row && row.user_id === userId && !row.revoked_at && row.expires_at > nowPH());
}

export function revokeSession(sid) {
  getDb().prepare('UPDATE sessions SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL').run(nowPH(), sid);
}

/** End every session of a user, except optionally the one in use. Returns how many ended. */
export function revokeUserSessions(userId, exceptSid = null) {
  return getDb()
    .prepare('UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL AND id IS NOT ?')
    .run(nowPH(), userId, exceptSid).changes;
}

export function listUserSessions(userId, currentSid) {
  return getDb()
    .prepare(
      `SELECT id, created_at, expires_at, ip, user_agent FROM sessions
       WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`,
    )
    .all(userId, nowPH())
    .map(({ id, ...s }) => ({ ...s, current: id === currentSid }));
}

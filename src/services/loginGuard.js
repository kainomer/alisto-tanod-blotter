// Lockout after repeated wrong passwords, counted PER USERNAME (stored in the database,
// so it survives restarts). Counting per username means one person's typing mistakes on
// the barangay hall Wi-Fi no longer lock out everyone else on the same connection.
// A much higher per-IP limit still slows down someone trying many usernames.
import { getDb } from '../db/index.js';
import { AppError } from '../utils/errors.js';
import { addMinutes, minutesBetween, nowPH } from '../utils/dates.js';

export const LOCK_AFTER = 5; // wrong passwords for one username
export const LOCK_MINUTES = 15;
const IP_LIMIT = 30; // failures from one IP address (any username) in the same window

export function assertNotLocked(username, ip) {
  const db = getDb();
  const since = addMinutes(nowPH(), -LOCK_MINUTES);
  const userFails = db
    .prepare('SELECT COUNT(*) AS n, MIN(failed_at) AS first FROM login_failures WHERE username = ? AND failed_at > ?')
    .get(username, since);
  if (userFails.n >= LOCK_AFTER) {
    const wait = Math.max(1, LOCK_MINUTES - minutesBetween(userFails.first, nowPH()));
    throw lockedError(`Too many wrong passwords for this account. Try again in ${wait} minute${wait === 1 ? '' : 's'}, or ask the captain to reset your password.`, wait);
  }
  const ipFails = db.prepare('SELECT COUNT(*) AS n FROM login_failures WHERE ip = ? AND failed_at > ?').get(ip ?? '', since).n;
  if (ipFails >= IP_LIMIT) throw lockedError('Too many failed logins from this connection. Please wait a few minutes and try again.', LOCK_MINUTES);
}

function lockedError(message, minutes) {
  const err = new AppError(message, 429);
  err.retryAfter = minutes * 60;
  return err;
}

export function recordFailure(username, ip) {
  const db = getDb();
  db.prepare('INSERT INTO login_failures (username, ip, failed_at) VALUES (?, ?, ?)').run(username, ip ?? '', nowPH());
  db.prepare('DELETE FROM login_failures WHERE failed_at < ?').run(addMinutes(nowPH(), -1440));
}

export function clearFailures(username) {
  getDb().prepare('DELETE FROM login_failures WHERE username = ?').run(username);
}

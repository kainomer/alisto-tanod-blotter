// Request handlers for /api/auth
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { SESSION_COOKIE } from '../middleware/auth.js';
import { audit } from '../services/auditService.js';
import { authenticate, changeOwnPassword, registerTanod } from '../services/userService.js';
import { assertNotLocked, clearFailures, recordFailure } from '../services/loginGuard.js';
import { createSession, listUserSessions, revokeSession, revokeUserSessions } from '../services/sessionService.js';
import { AuthError } from '../utils/errors.js';
import { SESSION_TTL_SECONDS } from '../utils/token.js';
import { DEMO_PASSWORD } from '../db/seedData.js';

const cookieOptions = () => ({
  httpOnly: true,
  sameSite: 'lax',
  secure: config.isProduction,
  maxAge: SESSION_TTL_SECONDS * 1000,
  path: '/',
});

export async function register(req, res) {
  const { confirm_password: _confirm, ...data } = req.valid;
  const user = await registerTanod(data);
  res.status(201).json({
    user,
    message: 'Account created. The barangay captain must approve it before you can log in.',
  });
}

export async function login(req, res) {
  const { username, password } = req.valid;
  assertNotLocked(username, req.ip);
  let user;
  try {
    user = await authenticate(username, password);
  } catch (err) {
    if (err instanceof AuthError) recordFailure(username, req.ip);
    throw err;
  }
  clearFailures(username);
  const session = createSession(user, req);
  res.cookie(SESSION_COOKIE, session.token, cookieOptions());
  res.json({ user });
}

export function logout(req, res) {
  if (req.user) {
    revokeSession(req.sessionId);
    audit({ userId: req.user.id, action: 'logout', entity: 'user', entityId: req.user.id });
  }
  res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
  res.status(204).end();
}

export function me(req, res) {
  if (!req.user) throw new AuthError();
  res.json({ user: req.user });
}

/** Change my own password. Every other device is logged out; this one stays logged in. */
export async function changePassword(req, res) {
  if (!req.user) throw new AuthError();
  await changeOwnPassword(req.user, req.valid.current_password, req.valid.password);
  const ended = revokeUserSessions(req.user.id, req.sessionId);
  res.json({ message: 'Password changed.', other_sessions_ended: ended });
}

export function sessions(req, res) {
  if (!req.user) throw new AuthError();
  res.json({ data: listUserSessions(req.user.id, req.sessionId) });
}

export function logoutOthers(req, res) {
  if (!req.user) throw new AuthError();
  const ended = revokeUserSessions(req.user.id, req.sessionId);
  audit({ userId: req.user.id, action: 'logout_others', entity: 'user', entityId: req.user.id, details: { ended } });
  res.json({ ended });
}

/** Sample accounts for the presentation (only when DEMO_MODE is on). */
export function demoAccounts(_req, res) {
  if (!config.demoMode) return res.json({ enabled: false, accounts: [] });
  const pick = getDb().prepare(
    `SELECT username, full_name, role FROM users WHERE role = ? AND status = 'active' ORDER BY id LIMIT 2`,
  );
  const accounts = ['captain', 'secretary', 'tanod'].flatMap((role) => pick.all(role));
  res.json({ enabled: true, password: DEMO_PASSWORD, accounts });
}

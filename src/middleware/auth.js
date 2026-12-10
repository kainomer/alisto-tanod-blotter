// Authentication and role checks.
import { getDb } from '../db/index.js';
import { verifyToken } from '../utils/token.js';
import { AuthError, ForbiddenError } from '../utils/errors.js';
import { publicUser } from '../services/userService.js';
import { isSessionActive } from '../services/sessionService.js';

export const SESSION_COOKIE = 'tanod_session';

/** Runs on every request: if a valid session cookie exists, attach req.user. */
export function loadUser(req, _res, next) {
  const payload = verifyToken(req.cookies?.[SESSION_COOKIE]);
  // The session row must still be open: logout, a password change or a disabled account revokes it.
  if (payload?.uid && isSessionActive(payload.sid, payload.uid)) {
    const row = getDb()
      .prepare('SELECT u.*, p.name AS purok_name FROM users u LEFT JOIN puroks p ON p.id = u.purok_id WHERE u.id = ?')
      .get(payload.uid);
    // A disabled account or a changed role ends the session right away.
    if (row && row.status === 'active' && row.role === payload.role) {
      req.user = publicUser(row);
      req.sessionId = payload.sid;
    }
  }
  next();
}

/** API guard: 401 when not logged in. */
export function requireAuth(req, _res, next) {
  if (!req.user) return next(new AuthError());
  next();
}

/** API guard: 403 unless the user has one of the roles. */
export function requireRole(...roles) {
  return (req, _res, next) => {
    if (!req.user) return next(new AuthError());
    if (!roles.includes(req.user.role)) {
      return next(new ForbiddenError(`This action is only for: ${roles.join(', ')}`));
    }
    next();
  };
}

/** Page guard: send visitors who are not logged in to the login page. */
export function requirePageLogin(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.redirect(`/login?next=${encodeURIComponent(req.originalUrl)}`);
    if (roles.length && !roles.includes(req.user.role)) return res.redirect('/dashboard?denied=1');
    next();
  };
}

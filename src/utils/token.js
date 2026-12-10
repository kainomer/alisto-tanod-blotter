// Signed session tokens (HMAC-SHA256 with the built-in crypto module).
// Token format: base64url(JSON payload) + "." + base64url(signature)
// The token is stored in an httpOnly cookie, so browser JavaScript cannot read it.
import crypto from 'node:crypto';
import { config } from '../config.js';

const DEFAULT_TTL_SECONDS = 60 * 60 * 12; // 12-hour tanod shift
let fallbackSecret = null;

function secret() {
  if (config.sessionSecret) return config.sessionSecret;
  // No SESSION_SECRET set: make a random one for this process. Logins will not
  // survive a restart, which is acceptable locally but must be fixed in production.
  fallbackSecret ??= crypto.randomBytes(32).toString('hex');
  return fallbackSecret;
}

const sign = (data) => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function createToken(payload, ttlSeconds = DEFAULT_TTL_SECONDS) {
  const body = { ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds };
  const encoded = Buffer.from(JSON.stringify(body)).toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

/** Returns the payload, or null when the token is missing, tampered with or expired. */
export function verifyToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, signature] = token.split('.');
  const expected = sign(encoded);
  const a = Buffer.from(signature ?? '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

export const SESSION_TTL_SECONDS = DEFAULT_TTL_SECONDS;

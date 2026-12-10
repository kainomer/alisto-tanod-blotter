// Password hashing with the built-in crypto module (scrypt), no extra package.
// Stored format: scrypt$<salt hex>$<hash hex>
import crypto from 'node:crypto';

const KEY_LENGTH = 64;
const SALT_BYTES = 16;

/**
 * Hash a password. Uses the Node.js *callback* API crypto.scrypt(password, salt,
 * keylen, callback) wrapped in a Promise, so hashing runs on the libuv thread
 * pool and never blocks the event loop.
 */
export function hashPassword(password) {
  return new Promise((resolve, reject) => {
    if (typeof password !== 'string' || password.length === 0) {
      reject(new TypeError('Password must be a non-empty string'));
      return;
    }
    const salt = crypto.randomBytes(SALT_BYTES).toString('hex');
    crypto.scrypt(password, salt, KEY_LENGTH, (err, derivedKey) => {
      if (err) return reject(err);
      resolve(`scrypt$${salt}$${derivedKey.toString('hex')}`);
    });
  });
}

/** Compare a password with a stored hash in constant time. */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const [scheme, salt, hashHex] = stored.split('$');
  if (scheme !== 'scrypt' || !salt || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = await new Promise((resolve, reject) => {
    crypto.scrypt(password, salt, expected.length, (err, key) => (err ? reject(err) : resolve(key)));
  });
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Password policy shared by register, create-user and the slop comparison tests. */
export function passwordProblem(password) {
  if (typeof password !== 'string' || password.length < 8) return 'Password must be at least 8 characters';
  if (password.length > 72) return 'Password must be at most 72 characters';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must contain letters and numbers';
  return null;
}

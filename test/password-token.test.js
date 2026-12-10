import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
process.env.SESSION_SECRET = 'unit-test-secret';
const { hashPassword, verifyPassword, passwordProblem } = await import('../src/utils/password.js');
const { createToken, verifyToken } = await import('../src/utils/token.js');

describe('hashPassword / verifyPassword (async, crypto.scrypt)', () => {
  test('resolves to a salted scrypt hash, different every time', async () => {
    const a = await hashPassword('Bolasi@2026');
    const b = await hashPassword('Bolasi@2026');
    assert.match(a, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    assert.notEqual(a, b);
  });
  test('verifies the right password and rejects a wrong one', async () => {
    const hash = await hashPassword('Bolasi@2026');
    assert.equal(await verifyPassword('Bolasi@2026', hash), true);
    assert.equal(await verifyPassword('bolasi@2026', hash), false);
  });
  test('rejected Promise for an empty password', async () => {
    await assert.rejects(hashPassword(''), TypeError);
  });
  test('a malformed stored hash is simply "no match"', async () => {
    assert.equal(await verifyPassword('x', 'plain-text-password'), false);
  });
});

describe('passwordProblem', () => {
  test('accepts letters plus numbers', () => assert.equal(passwordProblem('tanod2026'), null));
  test('rejects letters only', () => assert.match(passwordProblem('password'), /letters and numbers/));
  test('boundary: 8 characters pass, 7 fail', () => {
    assert.equal(passwordProblem('abcd1234'), null);
    assert.match(passwordProblem('abc1234'), /at least 8/);
  });
});

describe('session tokens (HMAC)', () => {
  test('round trip keeps the payload', () => {
    const payload = verifyToken(createToken({ uid: 5, role: 'tanod' }));
    assert.equal(payload.uid, 5);
    assert.equal(payload.role, 'tanod');
  });
  test('a changed token is rejected (someone tried to become captain)', () => {
    const token = createToken({ uid: 5, role: 'tanod' });
    const [, sig] = token.split('.');
    const forged = `${Buffer.from(JSON.stringify({ uid: 5, role: 'captain', exp: 9999999999 })).toString('base64url')}.${sig}`;
    assert.equal(verifyToken(forged), null);
  });
  test('boundary: an expired token is rejected', () => {
    assert.equal(verifyToken(createToken({ uid: 5 }, -1)), null);
    assert.equal(verifyToken(undefined), null);
  });
});

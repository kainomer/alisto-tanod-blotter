// Endpoint tests: /api/auth (register, login, logout, me)
import { PASSWORD, loginAs, request, setupApp } from '../test-support/harness.js';
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let app;
before(async () => {
  app = await setupApp();
});

describe('POST /api/auth/login', () => {
  test('200 with an httpOnly session cookie and no password hash in the body', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'tanod01', password: PASSWORD });
    assert.equal(res.status, 200);
    assert.equal(res.body.user.role, 'tanod');
    assert.equal('password_hash' in res.body.user, false);
    assert.match(res.headers['set-cookie'][0], /tanod_session=.+HttpOnly/);
  });
  test('401 for a wrong password', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'tanod01', password: 'wrong-pass1' });
    assert.equal(res.status, 401);
    assert.deepEqual(res.body, { error: 'Wrong username or password' });
  });
  test('400 with field details when fields are missing', async () => {
    const res = await request(app).post('/api/auth/login').send({});
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.details.map((d) => d.field), ['username', 'password']);
  });
  test('403 for a pending account (tanod21 is waiting for approval)', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: 'tanod21', password: PASSWORD });
    assert.equal(res.status, 403);
    assert.match(res.body.error, /approve/);
  });
  test('400 for a body that is not valid JSON', async () => {
    const res = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{bad json');
    assert.equal(res.status, 400);
    assert.equal(res.body.error, 'Request body is not valid JSON');
  });
});

describe('POST /api/auth/register', () => {
  const body = { full_name: 'Juan Dela Cruz', username: 'juandc', password: 'Tanod2026x', confirm_password: 'Tanod2026x', purok_id: 2 };

  test('201: new account is a pending tanod even if the request asks to be captain', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...body, role: 'captain', status: 'active' });
    assert.equal(res.status, 201);
    assert.equal(res.body.user.role, 'tanod');
    assert.equal(res.body.user.status, 'pending');
  });
  test('409 for a username that is taken', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...body, username: 'TANOD01' });
    assert.equal(res.status, 409);
  });
  test('400 for a weak password and mismatched confirmation', async () => {
    const res = await request(app).post('/api/auth/register').send({ ...body, username: 'another1', password: 'short', confirm_password: 'nope' });
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.details.map((d) => d.field), ['password', 'confirm_password']);
  });
});

describe('session', () => {
  test('GET /api/auth/me is 401 without a session', async () => {
    const res = await request(app).get('/api/auth/me');
    assert.equal(res.status, 401);
  });
  test('logout (204) ends the session', async () => {
    const agent = await loginAs(app, 'secretary01');
    assert.equal((await agent.get('/api/auth/me')).status, 200);
    assert.equal((await agent.post('/api/auth/logout')).status, 204);
    assert.equal((await agent.get('/api/auth/me')).status, 401);
  });
  test('a forged cookie is ignored', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'tanod_session=eyJ1aWQiOjEsInJvbGUiOiJjYXB0YWluIn0.fake');
    assert.equal(res.status, 401);
  });
});

describe('Sessions end for real', () => {
  test('after logout, a copied session cookie no longer works', async () => {
    const login = await request(app).post('/api/auth/login').send({ username: 'tanod05', password: PASSWORD });
    const cookie = login.headers['set-cookie'][0].split(';')[0];
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 200);
    assert.equal((await request(app).post('/api/auth/logout').set('Cookie', cookie)).status, 204);
    assert.equal((await request(app).get('/api/auth/me').set('Cookie', cookie)).status, 401);
  });

  test('changing my password needs the current one and logs out my other devices', async () => {
    const phone = await loginAs(app, 'tanod06');
    const laptop = await loginAs(app, 'tanod06');
    const wrong = await laptop.post('/api/auth/password').send({ current_password: 'nope', password: 'NewPass-2026', confirm_password: 'NewPass-2026' });
    assert.equal(wrong.status, 400);
    const ok = await laptop.post('/api/auth/password').send({ current_password: PASSWORD, password: 'NewPass-2026', confirm_password: 'NewPass-2026' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.other_sessions_ended, 1);
    assert.equal((await laptop.get('/api/auth/me')).status, 200);
    assert.equal((await phone.get('/api/auth/me')).status, 401);
    await loginAs(app, 'tanod06', 'NewPass-2026');
  });

  test('5 wrong passwords lock that username only, not other users on the same connection', async () => {
    for (let n = 0; n < 5; n += 1) {
      assert.equal((await request(app).post('/api/auth/login').send({ username: 'tanod07', password: 'wrong-pass' })).status, 401);
    }
    const locked = await request(app).post('/api/auth/login').send({ username: 'tanod07', password: PASSWORD });
    assert.equal(locked.status, 429);
    assert.ok(locked.headers['retry-after']);
    assert.equal((await request(app).post('/api/auth/login').send({ username: 'tanod08', password: PASSWORD })).status, 200);
  });

  test('disabling an account ends its sessions right away', async () => {
    const captain = await loginAs(app, 'captain01');
    const victim = await loginAs(app, 'tanod09');
    const me = (await victim.get('/api/auth/me')).body.user;
    assert.equal((await captain.patch(`/api/users/${me.id}/status`).send({ status: 'disabled' })).status, 200);
    assert.equal((await victim.get('/api/auth/me')).status, 401);
    await captain.patch(`/api/users/${me.id}/status`).send({ status: 'active' });
    assert.equal((await victim.get('/api/auth/me')).status, 401); // must log in again
  });
});

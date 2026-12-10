// Endpoint tests: /api/users (captain), /api/reports, /api/geo with a mocked Nominatim, misc.
import { loginAs, request, setupApp, nowPH } from '../test-support/harness.js';
import { afterEach, before, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearGeocodeCache } from '../src/services/geocodeService.js';

let app;
let captain;
let secretary;
let tanod;

before(async () => {
  app = await setupApp();
  [captain, secretary, tanod] = await Promise.all([loginAs(app, 'captain01'), loginAs(app, 'secretary01'), loginAs(app, 'tanod01')]);
});
afterEach(() => mock.restoreAll());

describe('/api/users (captain only)', () => {
  test('captain lists users; one captain, at least 20 secretaries and tanods', async () => {
    for (const role of ['tanod', 'secretary']) {
      const res = await captain.get('/api/users').query({ role });
      assert.equal(res.status, 200);
      assert.ok(res.body.pagination.total >= 20, `${role}: ${res.body.pagination.total}`);
    }
    const captains = await captain.get('/api/users').query({ role: 'captain' });
    assert.equal(captains.body.pagination.total, 1);
  });
  test('403 for a tanod and a secretary', async () => {
    assert.equal((await tanod.get('/api/users')).status, 403);
    assert.equal((await secretary.get('/api/users')).status, 403);
  });
  test('create (201), duplicate (409), approve pending (200)', async () => {
    const body = { full_name: 'Maria Clara Ibarra', username: 'mariaclara', role: 'secretary', password: 'Secret2026x', phone: '09181234567' };
    const created = await captain.post('/api/users').send(body);
    assert.equal(created.status, 201);
    assert.equal(created.body.user.status, 'active');
    assert.equal((await captain.post('/api/users').send(body)).status, 409);

    const pending = (await captain.get('/api/users').query({ status: 'pending' })).body.data[0];
    const approved = await captain.patch(`/api/users/${pending.id}/status`).send({ status: 'active' });
    assert.equal(approved.status, 200);
    assert.equal(approved.body.user.status, 'active');
  });
  test('409 when deleting a user who has blotter records; 204 for a fresh user', async () => {
    const tanod01 = (await captain.get('/api/users').query({ q: 'tanod01' })).body.data.find((u) => u.username === 'tanod01');
    assert.equal((await captain.delete(`/api/users/${tanod01.id}`)).status, 409);
    const fresh = await captain.post('/api/users').send({ full_name: 'Temporary User', username: 'tempuser', role: 'tanod', password: 'Temp2026x' });
    assert.equal((await captain.delete(`/api/users/${fresh.body.user.id}`)).status, 204);
    assert.equal((await captain.get(`/api/users/${fresh.body.user.id}`)).status, 404);
  });
  test('a disabled user is logged out right away', async () => {
    const agent = await loginAs(app, 'tanod05');
    const me = (await agent.get('/api/auth/me')).body.user;
    await captain.patch(`/api/users/${me.id}/status`).send({ status: 'disabled' });
    assert.equal((await agent.get('/api/incidents')).status, 401);
  });
  test('the captain cannot disable themselves', async () => {
    const me = (await captain.get('/api/auth/me')).body.user;
    assert.equal((await captain.patch(`/api/users/${me.id}/status`).send({ status: 'disabled' })).status, 409);
  });
});

describe('/api/reports', () => {
  const month = nowPH().slice(0, 7);
  test('monthly summary 200', async () => {
    const res = await tanod.get('/api/reports/monthly').query({ month });
    assert.equal(res.status, 200);
    assert.equal(res.body.month, month);
    assert.ok(Array.isArray(res.body.byPurok));
  });
  test('400 for an invalid month', async () => {
    assert.equal((await tanod.get('/api/reports/monthly').query({ month: '2026-13' })).status, 400);
  });
  test('CSV for secretary (200 text/csv), 403 for tanod', async () => {
    const res = await secretary.get('/api/reports/monthly.csv').query({ month });
    assert.equal(res.status, 200);
    assert.match(res.headers['content-type'], /text\/csv/);
    assert.match(res.text, /Blotter No\.,Date and Time/);
    assert.equal((await tanod.get('/api/reports/monthly.csv').query({ month })).status, 403);
  });
  test('PDF report streams a real PDF', async () => {
    const res = await captain.get('/api/reports/monthly.pdf').query({ month }).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.subarray(0, 5).toString(), '%PDF-');
  });
  test('Word and Excel downloads are real Office files (ZIP), 403 for tanod', async () => {
    const binary = (r, cb) => {
      const chunks = [];
      r.on('data', (c) => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    for (const [ext, type, part] of [
      ['docx', /wordprocessingml/, 'word/document.xml'],
      ['xlsx', /spreadsheetml/, 'xl/workbook.xml'],
    ]) {
      const res = await secretary.get(`/api/reports/monthly.${ext}`).query({ month }).buffer(true).parse(binary);
      assert.equal(res.status, 200, ext);
      assert.match(res.headers['content-type'], type);
      assert.match(res.headers['content-disposition'], new RegExp(`attachment; filename="?monthly-report-bolasi-${month}\\.${ext}"?`));
      assert.equal(res.body.readUInt32LE(0), 0x04034b50, `${ext} starts with a ZIP header`);
      assert.ok(res.body.includes(Buffer.from(part)), `${ext} has ${part}`);
      assert.equal((await tanod.get(`/api/reports/monthly.${ext}`).query({ month })).status, 403);
    }
  });
  test('dashboard numbers', async () => {
    const res = await captain.get('/api/reports/dashboard');
    assert.equal(res.status, 200);
    assert.equal(res.body.trend.length, 6);
    assert.equal(typeof res.body.trend[5].patrols, 'number');
    assert.equal(typeof res.body.stats.pendingUsers, 'number');
    const s = res.body.security;
    assert.ok(s.resolved + s.pending <= s.totalReports);
    assert.ok(s.patrolsDone <= s.patrolsPlanned);
    assert.ok(Array.isArray(res.body.activity) && res.body.activity.length <= 5);
  });
  test('a tanod only sees their own activity on the dashboard', async () => {
    const me = (await tanod.get('/api/auth/me')).body.user;
    const res = await tanod.get('/api/reports/dashboard');
    assert.equal(res.status, 200);
    for (const a of res.body.activity.filter((x) => x.kind === 'filed')) {
      const detail = await tanod.get(`/api/incidents/${a.ref_id}`);
      assert.equal(detail.body.incident.recorded_by, me.id);
    }
  });
});

describe('/api/geo/search (Nominatim through our server)', () => {
  test('200 with results when the outside API works (mocked)', async () => {
    clearGeocodeCache();
    mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([{ display_name: 'Bolasi Chapel', lat: '16.148', lon: '120.424' }]), { status: 200 }));
    const res = await tanod.get('/api/geo/search').query({ q: 'Bolasi chapel' });
    assert.equal(res.status, 200);
    assert.equal(res.body.results[0].name, 'Bolasi Chapel');
  });
  test('502 with a friendly JSON error when the outside API is down; the server keeps running', async () => {
    clearGeocodeCache();
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });
    const res = await tanod.get('/api/geo/search').query({ q: 'basketball court' });
    assert.equal(res.status, 502);
    assert.match(res.body.error, /could not be reached/);
    assert.equal((await request(app).get('/api/health')).status, 200);
  });
});

describe('misc', () => {
  test('unknown API route is a JSON 404', async () => {
    const res = await request(app).get('/api/nothing-here');
    assert.equal(res.status, 404);
    assert.match(res.body.error, /not found/);
  });
  test('audit trail is captain only', async () => {
    assert.equal((await captain.get('/api/audit')).status, 200);
    assert.equal((await tanod.get('/api/audit')).status, 403);
  });
  test('protected pages redirect to login', async () => {
    const res = await request(app).get('/dashboard');
    assert.equal(res.status, 302);
    assert.match(res.headers.location, /^\/login\?next=/);
  });
  test('security headers are set (helmet)', async () => {
    const res = await request(app).get('/login');
    assert.match(res.headers['content-security-policy'], /script-src 'self'/);
    assert.equal(res.headers['x-powered-by'], undefined);
  });
});

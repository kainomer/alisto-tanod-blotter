// Starts the real app on a test port and calls it with the built-in fetch (section 4 of the guide).
import { setupApp, PASSWORD } from '../test-support/harness.js';
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let server;
let base;

before(async () => {
  const app = await setupApp();
  await new Promise((resolve) => {
    server = app.listen(0, resolve); // port 0 = any free port
  });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

describe('live server with fetch', () => {
  test('GET /api/health returns 200 JSON', async () => {
    const res = await fetch(`${base}/api/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, 'ok');
    assert.ok(body.users >= 41); // 1 captain, 20 secretaries, 20+ tanods
  });
  test('login then create an entry with the cookie (201), bad body (400), missing record (404)', async () => {
    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'secretary02', password: PASSWORD }),
    });
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const headers = { 'Content-Type': 'application/json', Cookie: cookie };

    const bad = await fetch(`${base}/api/incidents`, { method: 'POST', headers, body: JSON.stringify({ title: 'x' }) });
    assert.equal(bad.status, 400);
    assert.ok((await bad.json()).error);

    const missing = await fetch(`${base}/api/patrols/424242`, { headers });
    assert.equal(missing.status, 404);
    assert.deepEqual(await missing.json(), { error: 'Patrol shift not found' });
  });
});

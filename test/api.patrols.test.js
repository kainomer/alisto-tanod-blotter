// Endpoint tests: /api/patrols (schedule, overlap check, start, log entries, complete)
import { addMinutes, currentShiftSlot, loginAs, nowPH, setupApp } from '../test-support/harness.js';
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let app;
let captain;
let secretary;
let tanodA;
let ids;

before(async () => {
  app = await setupApp();
  captain = await loginAs(app, 'captain01');
  secretary = await loginAs(app, 'secretary01');
  // Two brand-new tanods, so no seeded patrol overlaps with the tests.
  const make = (username) =>
    captain.post('/api/users').send({ full_name: `Test ${username}`, username, role: 'tanod', password: 'Tanod2026x' });
  const [a, b] = await Promise.all([make('testtanoda'), make('testtanodb')]);
  ids = { a: a.body.user.id, b: b.body.user.id };
  tanodA = await loginAs(app, 'testtanoda', 'Tanod2026x');
});

const futureDate = () => addMinutes(nowPH(), 6 * 24 * 60).slice(0, 10);

describe('POST /api/patrols', () => {
  test('201 schedules a patrol with a PTL code', async () => {
    const res = await tanodA.post('/api/patrols').send({ shift_date: futureDate(), shift_type: 'night', leader_id: ids.a, member_ids: [ids.a, ids.b], route: [1, 3] });
    assert.equal(res.status, 201);
    assert.match(res.body.patrol.shift_code, /^PTL-\d{8}-N-[0-9A-F]{4}$/);
    assert.equal(res.body.patrol.starts_at, `${futureDate()} 14:00`);
  });
  test('409 when a tanod is already on a patrol at the same time', async () => {
    const res = await captain.post('/api/patrols').send({ shift_date: futureDate(), shift_type: 'night', leader_id: ids.b, member_ids: [ids.a, ids.b] });
    assert.equal(res.status, 409);
    assert.match(res.body.error, /already on patrol/);
  });
  test('400 for a one-person patrol (buddy system)', async () => {
    const res = await captain.post('/api/patrols').send({ shift_date: futureDate(), shift_type: 'day', leader_id: ids.a, member_ids: [ids.a] });
    assert.equal(res.status, 400);
  });
  test('403 when a tanod schedules a patrol without themselves', async () => {
    const res = await tanodA.post('/api/patrols').send({ shift_date: futureDate(), shift_type: 'day', leader_id: 41, member_ids: [41, 42] });
    assert.equal(res.status, 403);
  });
});

describe('patrol lifecycle', () => {
  test('start, log an entry, complete (and the rules in between)', async () => {
    const slot = currentShiftSlot();
    const created = await secretary.post('/api/patrols').send({ ...slot, leader_id: ids.a, member_ids: [ids.a, ids.b], route: [2] });
    assert.equal(created.status, 201);
    const id = created.body.patrol.id;

    assert.equal((await tanodA.post(`/api/patrols/${id}/entries`).send({ purok_id: 2, entry_type: 'routine', observation: 'All clear' })).status, 409, 'cannot log before start');
    assert.equal((await tanodA.patch(`/api/patrols/${id}/status`).send({ status: 'completed' })).status, 400, 'cannot skip to completed');
    assert.equal((await tanodA.patch(`/api/patrols/${id}/status`).send({ status: 'cancelled' })).status, 403, 'tanods cannot cancel');

    const started = await tanodA.patch(`/api/patrols/${id}/status`).send({ status: 'ongoing' });
    assert.equal(started.status, 200);
    assert.equal(started.body.patrol.status, 'ongoing');

    assert.equal((await tanodA.patch(`/api/patrols/${id}/status`).send({ status: 'completed' })).status, 400, 'needs a log entry first');

    const entry = await tanodA.post(`/api/patrols/${id}/entries`).send({ purok_id: 2, entry_type: 'routine', observation: 'Checked the waiting shed. All clear.' });
    assert.equal(entry.status, 201);
    const outside = await tanodA.post(`/api/patrols/${id}/entries`).send({ purok_id: 2, entry_type: 'routine', observation: 'Late note', logged_at: addMinutes(nowPH(), -24 * 60) });
    assert.equal(outside.status, 400);

    const done = await tanodA.patch(`/api/patrols/${id}/status`).send({ status: 'completed' });
    assert.equal(done.status, 200);
    assert.ok(done.body.patrol.ended_at);
  });

  test('a future patrol cannot be started yet', async () => {
    const { body } = await secretary.post('/api/patrols').send({ shift_date: futureDate(), shift_type: 'day', leader_id: ids.a, member_ids: [ids.a, ids.b] });
    const res = await tanodA.patch(`/api/patrols/${body.patrol.id}/status`).send({ status: 'ongoing' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /2 hours/);
  });
});

describe('GET and DELETE /api/patrols', () => {
  test('list has at least 20 seeded shifts', async () => {
    const res = await secretary.get('/api/patrols').query({ limit: 50 });
    assert.equal(res.status, 200);
    assert.ok(res.body.pagination.total >= 20);
  });
  test('tanod cannot delete (403); captain can (204); then 404', async () => {
    const { body } = await secretary.post('/api/patrols').send({ shift_date: addMinutes(nowPH(), 9 * 1440).slice(0, 10), shift_type: 'graveyard', leader_id: ids.a, member_ids: [ids.a, ids.b] });
    assert.equal((await tanodA.delete(`/api/patrols/${body.patrol.id}`)).status, 403);
    assert.equal((await captain.delete(`/api/patrols/${body.patrol.id}`)).status, 204);
    assert.equal((await captain.get(`/api/patrols/${body.patrol.id}`)).status, 404);
  });
});

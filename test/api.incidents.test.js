// Endpoint tests: /api/incidents (blotter CRUD, search, status workflow, roles)
import { loginAs, request, setupApp, validIncident, verifyComplainants, addMinutes, nowPH } from '../test-support/harness.js';
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let app;
let tanod;
let otherTanod;
let secretary;
let captain;

/** File an entry as the tanod, then the secretary verifies the complainant's ID. */
async function fileVerified(body = validIncident()) {
  const { incident } = (await tanod.post('/api/incidents').send(body)).body;
  return verifyComplainants(secretary, incident);
}

before(async () => {
  app = await setupApp();
  [tanod, otherTanod, secretary, captain] = await Promise.all([
    loginAs(app, 'tanod01'),
    loginAs(app, 'tanod02'),
    loginAs(app, 'secretary01'),
    loginAs(app, 'captain01'),
  ]);
});

describe('GET /api/incidents', () => {
  test('200 with paginated sample data (at least 20 records)', async () => {
    const res = await tanod.get('/api/incidents').query({ limit: 5 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.length, 5);
    assert.ok(res.body.pagination.total >= 20);
  });
  test('search by purok and date range only returns matching rows', async () => {
    const from = addMinutes(nowPH(), -60 * 24 * 60).slice(0, 10);
    const res = await tanod.get('/api/incidents').query({ purok_id: 3, from, limit: 100 });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.every((i) => i.purok_id === 3 && i.incident_at >= `${from} 00:00`));
  });
  test('400 when the date range is backwards', async () => {
    const res = await tanod.get('/api/incidents').query({ from: '2026-12-01', to: '2026-11-01' });
    assert.equal(res.status, 400);
    assert.match(res.body.error, /on or after/);
  });
  test('401 without logging in', async () => {
    assert.equal((await request(app).get('/api/incidents')).status, 401);
  });
});

describe('GET /api/incidents/:id', () => {
  test('200 with parties, history and permissions', async () => {
    const res = await secretary.get('/api/incidents/1');
    assert.equal(res.status, 200);
    assert.ok(res.body.incident.parties.length >= 1);
    assert.ok(res.body.incident.history.length >= 1);
    assert.ok('nextStatuses' in res.body.incident.permissions);
  });
  test('404 for a record that does not exist', async () => {
    const res = await tanod.get('/api/incidents/99999');
    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'Blotter entry not found' });
  });
  test('400 for an id that is not a number', async () => {
    assert.equal((await tanod.get('/api/incidents/abc')).status, 400);
  });
});

describe('POST /api/incidents', () => {
  test('201 creates a blotter entry with a blotter number and "filed" status', async () => {
    const res = await tanod.post('/api/incidents').send(validIncident());
    assert.equal(res.status, 201);
    assert.match(res.body.incident.blotter_no, /^BLT-\d{4}-\d{4}-[0-9A-F]{4}$/);
    assert.equal(res.body.incident.status, 'filed');
    assert.equal(res.headers.location, `/api/incidents/${res.body.incident.id}`);
  });
  test('400 with details when required fields are missing', async () => {
    const res = await tanod.post('/api/incidents').send({ category: 'noise' });
    assert.equal(res.status, 400);
    assert.ok(res.body.details.some((d) => d.field === 'narrative'));
  });
  test('400 for an incident in the future', async () => {
    const res = await tanod.post('/api/incidents').send(validIncident({ incident_at: addMinutes(nowPH(), 120) }));
    assert.equal(res.status, 400);
    assert.match(res.body.error, /future/);
  });
  test('400 when no party is the complainant', async () => {
    const res = await tanod.post('/api/incidents').send(validIncident({ parties: [{ party_role: 'witness', full_name: 'Ana Reyes' }] }));
    assert.equal(res.status, 400);
    assert.match(res.body.error, /complainant/);
  });
  test('400 for a bad party phone number, naming the party', async () => {
    const res = await tanod.post('/api/incidents').send(validIncident({ parties: [{ party_role: 'complainant', full_name: 'Ana Reyes', contact_no: '12345' }] }));
    assert.equal(res.status, 400);
    assert.equal(res.body.details[0].field, 'parties[0].contact_no');
  });
  test('400 for a purok that does not exist and a pin outside the barangay', async () => {
    assert.equal((await tanod.post('/api/incidents').send(validIncident({ purok_id: 999 }))).status, 400);
    assert.equal((await tanod.post('/api/incidents').send(validIncident({ lat: 14.5995, lng: 120.9842 }))).status, 400);
  });
  test('415 when the body is not JSON', async () => {
    const res = await tanod.post('/api/incidents').set('Content-Type', 'text/plain').send('hello');
    assert.equal(res.status, 415);
  });
});

describe('PUT /api/incidents/:id (edit rules)', () => {
  test('a tanod edits their own filed entry; another tanod gets 403', async () => {
    const created = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    const edited = await tanod.put(`/api/incidents/${created.id}`).send(validIncident({ title: 'Loud videoke, owner warned' }));
    assert.equal(edited.status, 200);
    assert.equal(edited.body.incident.title, 'Loud videoke, owner warned');
    const blocked = await otherTanod.put(`/api/incidents/${created.id}`).send(validIncident());
    assert.equal(blocked.status, 403);
  });
  test('404 when editing a missing record', async () => {
    assert.equal((await captain.put('/api/incidents/99999').send(validIncident())).status, 404);
  });
});

describe('PATCH /api/incidents/:id/status (case workflow)', () => {
  test('filed -> under mediation -> settled, recorded in history', async () => {
    const { id } = await fileVerified();
    assert.equal((await tanod.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation' })).status, 403);
    assert.equal((await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation' })).status, 200);
    const noRemarks = await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'settled' });
    assert.equal(noRemarks.status, 400);
    const settled = await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'settled', remarks: 'Amicable settlement signed' });
    assert.equal(settled.status, 200);
    assert.equal(settled.body.incident.status, 'settled');
    assert.deepEqual(settled.body.incident.history.map((h) => h.to_status), ['filed', 'under_mediation', 'settled']);
    // closed cases are read-only
    assert.equal((await captain.put(`/api/incidents/${id}`).send(validIncident())).status, 403);
  });
  test('only the captain endorses to the police', async () => {
    const { id } = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    const body = { status: 'endorsed_police', remarks: 'Serious injury, for filing' };
    assert.equal((await secretary.patch(`/api/incidents/${id}/status`).send(body)).status, 403);
    assert.equal((await captain.patch(`/api/incidents/${id}/status`).send(body)).status, 200);
  });
});

describe('Entries are voided, never deleted', () => {
  test('DELETE is refused (405) for everyone', async () => {
    const { id } = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    assert.equal((await captain.delete(`/api/incidents/${id}`)).status, 405);
    assert.equal((await captain.get(`/api/incidents/${id}`)).status, 200);
  });
  test('only the captain voids, a reason is required, and the entry leaves the list but stays on record', async () => {
    const { id, blotter_no } = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    assert.equal((await secretary.post(`/api/incidents/${id}/void`).send({ reason: 'Duplicate of an earlier entry' })).status, 403);
    assert.equal((await captain.post(`/api/incidents/${id}/void`).send({ reason: 'dup' })).status, 400);
    const res = await captain.post(`/api/incidents/${id}/void`).send({ reason: 'Duplicate of an earlier entry' });
    assert.equal(res.status, 200);
    assert.ok(res.body.incident.voided_at);
    assert.equal(res.body.incident.permissions.canEdit, false);
    const list = await captain.get('/api/incidents').query({ q: blotter_no });
    assert.equal(list.body.data.length, 0);
    const voided = await captain.get('/api/incidents').query({ q: blotter_no, voided: 'true' });
    assert.equal(voided.body.data.length, 1);
    assert.equal((await captain.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation' })).status, 409);
    const auditRows = (await captain.get('/api/audit').query({ entity: 'incident' })).body.data;
    assert.ok(auditRows.some((r) => r.action === 'void' && r.entity_id === id));
  });
});

describe('Lupon (Katarungang Pambarangay) workflow', () => {
  test('mediation starts a 15-day clock, Pangkat adds 15, captain extends once, then CFA', async () => {
    const { id } = await fileVerified();
    let res = await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation' });
    assert.equal(res.body.incident.kp.stage, 'mediation');
    assert.equal(res.body.incident.kp.days_left, 15);

    const when = addMinutes(nowPH(), 2 * 1440);
    res = await secretary.post(`/api/incidents/${id}/hearings`).send({ scheduled_at: when });
    assert.equal(res.status, 201);
    const hearing = res.body.incident.hearings[0];
    assert.equal(hearing.stage, 'mediation');
    assert.equal((await tanod.post(`/api/incidents/${id}/hearings`).send({ scheduled_at: when })).status, 403);
    const summons = await secretary.get(`/api/incidents/${id}/hearings/${hearing.id}/summons.pdf`);
    assert.equal(summons.status, 200);
    assert.equal(summons.headers['content-type'], 'application/pdf');
    res = await secretary.patch(`/api/incidents/${id}/hearings/${hearing.id}`).send({ status: 'held', notes: 'Both parties appeared' });
    assert.equal(res.body.incident.hearings[0].status, 'held');

    res = await secretary.post(`/api/incidents/${id}/kp/conciliation`).send({ remarks: 'No agreement before the Punong Barangay' });
    assert.equal(res.body.incident.kp.stage, 'conciliation');
    assert.equal(res.body.incident.kp.can_extend, true);
    assert.equal((await secretary.post(`/api/incidents/${id}/kp/extend`).send({})).status, 403);
    res = await captain.post(`/api/incidents/${id}/kp/extend`).send({ remarks: 'Parties asked for more time' });
    assert.equal(res.body.incident.kp.days_left, 30);
    assert.equal((await captain.post(`/api/incidents/${id}/kp/extend`).send({})).status, 409);

    assert.equal((await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'cfa_issued', remarks: 'Conciliation failed' })).status, 403);
    res = await captain.patch(`/api/incidents/${id}/status`).send({ status: 'cfa_issued', remarks: 'Conciliation failed' });
    assert.equal(res.status, 200);
    assert.match(res.body.incident.cfa_no, /^CFA-\d{4}-\d{4}$/);
    const cfa = await secretary.get(`/api/incidents/${id}/cfa.pdf`);
    assert.equal(cfa.status, 200);
    assert.equal(cfa.body.subarray(0, 5).toString(), '%PDF-');
  });

  test('settling records a kasunduan; the captain can repudiate it within 10 days', async () => {
    const { id } = await fileVerified();
    await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation' });
    let res = await secretary.patch(`/api/incidents/${id}/status`).send({ status: 'settled', remarks: 'Respondent pays P2,000 by Friday' });
    const st = res.body.incident.settlements[0];
    assert.equal(st.terms, 'Respondent pays P2,000 by Friday');
    assert.equal(st.can_repudiate, true);
    assert.equal((await captain.get(`/api/incidents/${id}/settlements/${st.id}/kasunduan.pdf`)).status, 200);
    res = await captain.patch(`/api/incidents/${id}/status`).send({ status: 'under_mediation', remarks: 'Complainant repudiated: consent obtained by intimidation' });
    assert.equal(res.status, 200);
    assert.ok(res.body.incident.settlements[0].repudiated_at);
  });
});

describe('Certified copy, attachments, person lookup and privacy', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5c50000000049454e44ae426082', 'hex');

  test('certified copy is a PDF for the office, 403 for a tanod, and is audited', async () => {
    const { id } = await fileVerified();
    assert.equal((await tanod.get(`/api/incidents/${id}/certified-copy.pdf`)).status, 403);
    const res = await secretary.get(`/api/incidents/${id}/certified-copy.pdf`).query({ purpose: 'police report' });
    assert.equal(res.status, 200);
    assert.equal(res.headers['content-type'], 'application/pdf');
    const auditRows = (await captain.get('/api/audit').query({ entity: 'incident' })).body.data;
    assert.ok(auditRows.some((r) => r.action === 'print:certified_copy' && r.entity_id === id));
  });

  test('a photo can be attached and read back; a fake image is rejected', async () => {
    const { id } = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    const up = await tanod.post(`/api/incidents/${id}/attachments`).set('Content-Type', 'image/png').set('X-File-Name', 'scene.png').send(PNG);
    assert.equal(up.status, 201, JSON.stringify(up.body));
    const fake = await tanod.post(`/api/incidents/${id}/attachments`).set('Content-Type', 'image/png').send(Buffer.from('<script>alert(1)</script>xxxx'));
    assert.equal(fake.status, 400);
    const entry = (await secretary.get(`/api/incidents/${id}`)).body.incident;
    assert.equal(entry.attachments.length, 1);
    const file = await secretary.get(`/api/incidents/${id}/attachments/${entry.attachments[0].id}`);
    assert.equal(file.status, 200);
    assert.equal(file.headers['content-type'], 'image/png');
    // another tanod cannot open it
    assert.equal((await otherTanod.get(`/api/incidents/${id}/attachments/${entry.attachments[0].id}`)).status, 403);
  });

  test("a tanod does not see contact details on someone else's entry", async () => {
    const { id } = (await tanod.post('/api/incidents').send(validIncident())).body.incident;
    const own = (await tanod.get(`/api/incidents/${id}`)).body.incident;
    assert.equal(own.personal_details_hidden, false);
    const other = (await otherTanod.get(`/api/incidents/${id}`)).body.incident;
    assert.equal(other.personal_details_hidden, true);
    assert.ok(other.parties.every((p) => p.contact_no === null && p.address === null));
    assert.ok(other.parties.length > 0 && other.parties[0].full_name);
  });

  test('person lookup groups appearances by name (office only)', async () => {
    const entry = validIncident();
    const name = entry.parties[0].full_name;
    await tanod.post('/api/incidents').send(entry);
    await tanod.post('/api/incidents').send(entry);
    assert.equal((await tanod.get('/api/incidents/people').query({ q: name })).status, 403);
    const res = await secretary.get('/api/incidents/people').query({ q: name });
    assert.equal(res.status, 200);
    const person = res.body.data.find((p) => p.name.toLowerCase() === name.toLowerCase());
    assert.ok(person.total >= 2);
  });
});

describe('GET /api/incidents/map', () => {
  test('returns only pinned entries', async () => {
    const res = await tanod.get('/api/incidents/map');
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length > 0);
    assert.ok(res.body.data.every((i) => typeof i.lat === 'number' && typeof i.lng === 'number'));
  });
});

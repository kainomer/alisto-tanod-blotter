// Endpoint tests: /api/residents (complainant records, ID verification, case hold, tracking)
import { loginAs, request, setupApp, validIncident } from '../test-support/harness.js';
import { before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

let app;
let tanod;
let secretary;
let captain;

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a5c50000000049454e44ae426082', 'hex');

const person = (overrides = {}) => ({
  full_name: 'Lorna Bautista Mejia',
  birthdate: '1985-04-12',
  sex: 'F',
  contact_no: '09171112222',
  address: 'Purok 2, Bolasi, San Fabian, Pangasinan',
  purok_id: 2,
  is_resident: true,
  id_type: 'philsys',
  id_number: '1234-5678-9012-3456',
  ...overrides,
});

before(async () => {
  app = await setupApp();
  [tanod, secretary, captain] = await Promise.all([loginAs(app, 'tanod01'), loginAs(app, 'secretary01'), loginAs(app, 'captain01')]);
});

describe('Resident records', () => {
  let created;
  test('201: a tanod registers a walk-in complainant; the ID starts unverified', async () => {
    const res = await tanod.post('/api/residents').send(person());
    assert.equal(res.status, 201);
    created = res.body.resident;
    assert.equal(created.id_status, 'unverified');
    assert.equal(created.id_number, '••••3456', 'a tanod only sees the last 4 characters');
    assert.equal(created.birthdate, undefined, 'a tanod does not get the birthdate back');
  });
  test('409 for the same name and birthdate, with the existing record id', async () => {
    const res = await tanod.post('/api/residents').send(person({ full_name: 'lorna  bautista mejia' }));
    assert.equal(res.status, 409);
    assert.equal(res.body.details[0].existing_id, created.id);
  });
  test('400 for bad input: no purok, a number without an ID type, a future birthdate', async () => {
    assert.equal((await tanod.post('/api/residents').send(person({ full_name: 'Ana Purokless', purok_id: null }))).status, 400);
    assert.equal((await tanod.post('/api/residents').send(person({ full_name: 'Ana Typeless', id_type: '' }))).status, 400);
    assert.equal((await tanod.post('/api/residents').send(person({ full_name: 'Ana Future', birthdate: '2999-01-01' }))).status, 400);
  });
  test('a non-resident needs no purok and is saved without one', async () => {
    const res = await tanod.post('/api/residents').send(person({ full_name: 'Visitor From Dagupan', is_resident: false, purok_id: 4, address: 'Dagupan City' }));
    assert.equal(res.status, 201);
    assert.equal(res.body.resident.is_resident, false);
    assert.equal(res.body.resident.purok_id, null);
  });
  test('the list is open to every role; the office sees the full ID number', async () => {
    const asTanod = await tanod.get('/api/residents').query({ q: 'Lorna Bautista' });
    assert.equal(asTanod.status, 200);
    assert.equal(asTanod.body.data[0].id_number, '••••3456');
    const asOffice = await secretary.get('/api/residents').query({ q: 'Lorna Bautista' });
    assert.equal(asOffice.body.data[0].id_number, '1234-5678-9012-3456');
    assert.ok(asOffice.body.counts.verified > 0, 'sample data has verified residents');
  });
  test('the full record is for the office only (403 for a tanod, 404 when missing)', async () => {
    assert.equal((await tanod.get(`/api/residents/${created.id}`)).status, 403);
    assert.equal((await secretary.get(`/api/residents/${created.id}`)).status, 200);
    assert.equal((await secretary.get('/api/residents/99999')).status, 404);
    assert.equal((await request(app).get('/api/residents')).status, 401);
  });
});

describe('ID verification', () => {
  test('only the office verifies; a reason is required to reject', async () => {
    const { resident } = (await tanod.post('/api/residents').send(person({ full_name: 'Rodel Verify Test' }))).body;
    assert.equal((await tanod.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' })).status, 403);
    assert.equal((await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'rejected' })).status, 400);
    const rejected = await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'rejected', note: 'Photo is blurred, ask again' });
    assert.equal(rejected.body.resident.id_status, 'rejected');
    const ok = await captain.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.resident.id_status, 'verified');
    assert.equal(ok.body.resident.verified_by_name.length > 0, true);
    const audit = (await captain.get('/api/audit').query({ entity: 'resident' })).body.data;
    assert.ok(audit.some((a) => a.action === 'resident:id_verified' && a.entity_id === resident.id));
  });
  test('400 when verifying without an ID number on record', async () => {
    const { resident } = (await tanod.post('/api/residents').send(person({ full_name: 'Noel Noid', id_type: null, id_number: null }))).body;
    const res = await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' });
    assert.equal(res.status, 400);
  });
  test('changing the ID number of a verified record sends it back for checking', async () => {
    const { resident } = (await tanod.post('/api/residents').send(person({ full_name: 'Grace Change Test' }))).body;
    await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' });
    const res = await secretary.put(`/api/residents/${resident.id}`).send(person({ full_name: 'Grace Change Test', id_number: '9999-8888-7777-6666' }));
    assert.equal(res.status, 200);
    assert.equal(res.body.resident.id_status, 'unverified');
    assert.equal((await tanod.put(`/api/residents/${resident.id}`).send(person({ full_name: 'Grace Change Test' }))).status, 403);
  });
  test('ID photo: a tanod uploads it, only the office views it, fake files are refused', async () => {
    const { resident } = (await tanod.post('/api/residents').send(person({ full_name: 'Photo Upload Test' }))).body;
    const up = await tanod.put(`/api/residents/${resident.id}/id-photo`).set('Content-Type', 'image/png').send(PNG);
    assert.equal(up.status, 200);
    assert.equal(up.body.resident.has_id_photo, true);
    assert.equal((await tanod.get(`/api/residents/${resident.id}/id-photo`)).status, 403);
    const view = await secretary.get(`/api/residents/${resident.id}/id-photo`);
    assert.equal(view.status, 200);
    assert.equal(view.headers['content-type'], 'image/png');
    const fake = await tanod.put(`/api/residents/${resident.id}/id-photo`).set('Content-Type', 'image/png').send(Buffer.from('not really a picture at all'));
    assert.equal(fake.status, 400);
    await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' });
    const replace = await tanod.put(`/api/residents/${resident.id}/id-photo`).set('Content-Type', 'image/png').send(PNG);
    assert.equal(replace.status, 403, 'a verified ID is replaced by the office only');
  });
});

describe('Blotter entries: tracking and the ID hold', () => {
  test('a new complainant is linked to a resident record automatically, and the case is on hold', async () => {
    const body = validIncident({ parties: [{ party_role: 'complainant', full_name: 'Hold Case Complainant', address: 'Purok 5' }, { party_role: 'respondent', full_name: 'Some Respondent' }] });
    const res = await tanod.post('/api/incidents').send(body);
    assert.equal(res.status, 201, 'filing is never blocked by the ID');
    const { incident } = res.body;
    const complainant = incident.parties.find((p) => p.party_role === 'complainant');
    assert.ok(complainant.resident_id);
    assert.equal(incident.id_check.on_hold, true);

    const blocked = await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    assert.equal(blocked.status, 409);
    assert.match(blocked.body.error, /not yet verified/);
    assert.equal((await secretary.get(`/api/incidents/${incident.id}/certified-copy.pdf`)).status, 409);
    const office = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident;
    assert.equal(office.permissions.nextStatuses.find((s) => s.value === 'under_mediation').needsVerifiedId, true);

    await secretary.put(`/api/residents/${complainant.resident_id}`).send(person({ full_name: 'Hold Case Complainant', birthdate: null, address: 'Purok 5', purok_id: 5 }));
    await secretary.post(`/api/residents/${complainant.resident_id}/verification`).send({ decision: 'verified' });
    const moved = await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    assert.equal(moved.status, 200);
    assert.equal(moved.body.incident.id_check.on_hold, false);
  });
  test('the captain may still dismiss or endorse to police while the ID waits', async () => {
    const { incident } = (await tanod.post('/api/incidents').send(validIncident({ parties: [{ party_role: 'complainant', full_name: 'Urgent Police Case' }] }))).body;
    const res = await captain.patch(`/api/incidents/${incident.id}/status`).send({ status: 'endorsed_police', remarks: 'Serious injury, sent to PNP' });
    assert.equal(res.status, 200);
  });
  test('every entry of the same complainant shows on their record', async () => {
    const { resident } = (await tanod.post('/api/residents').send(person({ full_name: 'Repeat Complainant Uno' }))).body;
    const party = { party_role: 'complainant', full_name: 'typed name is replaced', resident_id: resident.id };
    const first = await tanod.post('/api/incidents').send(validIncident({ parties: [party] }));
    const second = await tanod.post('/api/incidents').send(validIncident({ title: 'Second complaint this month', parties: [party] }));
    assert.equal(first.status, 201);
    assert.equal(second.body.incident.parties[0].full_name, 'Repeat Complainant Uno', 'the name comes from the resident record');
    const record = (await secretary.get(`/api/residents/${resident.id}`)).body;
    assert.equal(record.counts.complainant, 2);
    assert.deepEqual(new Set(record.cases.map((c) => c.incident_id)), new Set([first.body.incident.id, second.body.incident.id]));
    assert.equal(record.on_hold, 2);
  });
  test('the same name and address reuses the record instead of making a second one', async () => {
    const party = { party_role: 'complainant', full_name: 'Same Address Person', address: 'Purok 1, Bolasi' };
    const a = (await tanod.post('/api/incidents').send(validIncident({ parties: [party] }))).body.incident;
    const b = (await tanod.post('/api/incidents').send(validIncident({ parties: [{ ...party, full_name: 'same  address person' }] }))).body.incident;
    assert.equal(a.parties[0].resident_id, b.parties[0].resident_id);
  });
  test('400 when the chosen resident record does not exist', async () => {
    const res = await tanod.post('/api/incidents').send(validIncident({ parties: [{ party_role: 'complainant', full_name: 'Ghost', resident_id: 99999 }] }));
    assert.equal(res.status, 400);
  });
});

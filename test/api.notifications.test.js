// Case updates for complainants by email (Mailjet): consent, failures,
// and the texts or emails the secretary sends from their own phone. Mailjet is
// replaced by a small local server, so no real message is ever sent by the tests.
import { loginAs, setupApp, validIncident } from '../test-support/harness.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const { flushNotifications, buildMessage, sendDueReminders } = await import('../src/services/notificationService.js');
const { addMinutes, nowPH } = await import('../src/utils/dates.js');

let tanod;
let secretary;
let fake;
let calls = [];
let failMail = false;

before(async () => {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body });
      res.writeHead(failMail ? 400 : 200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(failMail
        ? { Messages: [{ Status: 'error', Errors: [{ ErrorMessage: 'Recipient email is not valid' }] }] }
        : { Messages: [{ Status: 'success' }] }));
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  Object.assign(process.env, {
    MAILJET_API_KEY: 'mj-key', MAILJET_SECRET_KEY: 'mj-secret', MAIL_FROM_EMAIL: 'barangay@example.com', MAILJET_API_URL: `${base}/v3.1/send`,
  });
  const app = await setupApp();
  [tanod, secretary] = await Promise.all([loginAs(app, 'tanod01'), loginAs(app, 'secretary01')]);
});
after(() => fake.close());
beforeEach(() => {
  calls = [];
  failMail = false;
});

let counter = 0;
/** A complainant with a verified ID, then a new entry for them, filed by the tanod. */
async function caseFor({ consent = true, email = 'complainant@example.com', mobile = '09171234567' } = {}) {
  counter += 1;
  const resident = (await secretary.post('/api/residents').send({
    full_name: `Notice Test Person ${'ABCDEFGHIJKLMNOPQRSTUVWXYZ'[counter]}`, birthdate: '1990-01-01', purok_id: 3, is_resident: true,
    id_type: 'philsys', id_number: `1234-0000-${String(counter).padStart(4, '0')}`, email, contact_no: mobile, notify_ok: consent,
  })).body.resident;
  await secretary.post(`/api/residents/${resident.id}/verification`).send({ decision: 'verified' });
  const incident = (await tanod.post('/api/incidents').send(validIncident({
    narrative: 'SECRET NARRATIVE: the neighbour shouted at the complainant over the fence line.',
    parties: [{ party_role: 'complainant', full_name: 'From record', resident_id: resident.id }],
  }))).body.incident;
  await flushNotifications();
  calls = [];
  return { resident, incident };
}

describe('Automatic case updates', () => {
  test('moving the case to mediation emails the complainant through Mailjet', async () => {
    const { incident } = await caseFor();
    const res = await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    assert.equal(res.status, 200);
    await flushNotifications();

    const mail = calls.find((c) => c.url === '/v3.1/send');
    assert.ok(mail, 'Mailjet was called');
    assert.equal(mail.auth, `Basic ${Buffer.from('mj-key:mj-secret').toString('base64')}`);
    const sent = JSON.parse(mail.body).Messages[0];
    assert.equal(sent.To[0].Email, 'complainant@example.com');
    assert.match(sent.TextPart, /mediation/);
    assert.doesNotMatch(sent.TextPart, /SECRET NARRATIVE/, 'the narrative is never sent');

    assert.equal(sent.From.Email, 'barangay@example.com');
    assert.match(sent.Subject, new RegExp(incident.blotter_no));

    const history = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history;
    assert.deepEqual(history.filter((h) => h.event === 'status:under_mediation').map((h) => [h.channel, h.status]), [['email', 'sent']]);
  });

  test('a hearing date is sent too', async () => {
    const { incident } = await caseFor();
    await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    await flushNotifications();
    calls = [];
    const res = await secretary.post(`/api/incidents/${incident.id}/hearings`).send({ scheduled_at: '2099-01-05 09:00', venue: 'Barangay Hall' });
    assert.equal(res.status, 201);
    await flushNotifications();
    const mail = JSON.parse(calls.find((c) => c.url.includes('/v3.1/send')).body).Messages[0];
    assert.match(mail.TextPart, /Jan 5, 2099, 9:00 AM/);
  });

  test('nothing is sent to a complainant who did not agree to receive updates', async () => {
    const { incident } = await caseFor({ consent: false });
    await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    await flushNotifications();
    assert.equal(calls.length, 0);
  });

  test('a failed email is logged as failed and does not undo the case update', async () => {
    const { incident } = await caseFor();
    failMail = true;
    const res = await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    assert.equal(res.status, 200);
    assert.equal(res.body.incident.status, 'under_mediation');
    await flushNotifications();
    const mail = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history.find((h) => h.channel === 'email');
    assert.equal(mail.status, 'failed');
    assert.match(mail.error, /Recipient email is not valid/);
  });

  test('without the keys, updates are logged as skipped and nothing leaves the server', async () => {
    const saved = { ...process.env };
    delete process.env.MAILJET_API_KEY;
    try {
      const { incident } = await caseFor();
      await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
      await flushNotifications();
      assert.equal(calls.length, 0);
      const updates = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates;
      assert.deepEqual(updates.auto, { email: false });
      assert.ok(updates.history.every((h) => h.status === 'skipped'));
    } finally {
      Object.assign(process.env, saved);
    }
  });
});

describe('Updates sent from the secretary\'s own email app', () => {
  test('the office logs an email it opened; tanods cannot; a missing email is refused', async () => {
    const { resident, incident } = await caseFor();
    const body = { channel: 'email_manual', resident_id: resident.id };
    assert.equal((await tanod.post(`/api/incidents/${incident.id}/notifications`).send(body)).status, 403);
    assert.equal((await secretary.post(`/api/incidents/${incident.id}/notifications`).send(body)).status, 201);
    const updates = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates;
    assert.equal(updates.history[0].status, 'opened');
    assert.match(updates.recipients[0].text, /Status: Naitala \(Filed\)/);
    assert.equal(updates.recipients[0].sms, undefined, 'no text messages any more');
    const noEmail = await caseFor({ email: null });
    const res = await secretary.post(`/api/incidents/${noEmail.incident.id}/notifications`).send({ channel: 'email_manual', resident_id: noEmail.resident.id });
    assert.equal(res.status, 400);
    const sms = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'sms_manual', resident_id: resident.id });
    assert.equal(sms.status, 400, 'text channels are no longer accepted');
  });
  test('tanods do not get the complainants\' contact list', async () => {
    const { incident } = await caseFor();
    assert.equal((await tanod.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates, undefined);
  });
});

describe('Ready-made messages, consent proof and hearing reminders', () => {
  test('the secretary gets ready-made messages and the edited one is what is recorded', async () => {
    const { incident, resident } = await caseFor();
    const person = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.recipients[0];
    const keys = person.templates.map((t) => t.key);
    assert.equal(keys[0], 'status:filed');
    assert.ok(keys.includes('visit_office'));
    assert.ok(!keys.includes('bring_id'), 'no "bring your ID" message once the ID is verified');
    assert.match(person.templates[0].text, /Shirley Padilla/, 'signed by the secretary, not "automatic"');
    const body = 'Magandang araw po. Pakipunta po bukas sa barangay hall, 9 AM. Salamat po.';
    const res = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email_manual', resident_id: resident.id, template: 'visit_office', body });
    assert.equal(res.status, 201);
    const latest = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history[0];
    assert.equal(latest.event, 'visit_office');
  });

  test('the update says the status, the date and the next step, without the ID reminder once verified', async () => {
    const { incident } = await caseFor();
    const t = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.recipients[0].templates[0];
    assert.match(t.text, /Status: Naitala \(Filed\)/);
    assert.match(t.text, /Huling update: [A-Z][a-z]{2} \d{1,2}, \d{4}/);
    assert.match(t.text, /Susunod na hakbang: /);
    assert.doesNotMatch(t.text, /hindi pa po na-verify/);
    assert.match(t.subject, /Status: Naitala/);
  });

  test('Send email now sends the edited email through Mailjet and records it as sent; a failure says why', async () => {
    const { incident, resident } = await caseFor();
    calls = [];
    const body = 'Magandang araw po. Edited na update ng inyong blotter. Salamat po.';
    const res = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email', resident_id: resident.id, subject: 'Update po', body });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'sent');
    const mail = JSON.parse(calls.find((c) => c.url.includes('/v3.1/send')).body).Messages[0];
    assert.equal(mail.TextPart, body);
    assert.equal(mail.Subject, 'Update po');
    failMail = true;
    const bad = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email', resident_id: resident.id });
    assert.equal(bad.status, 502);
    assert.match(bad.body.error, /Not sent: .*Recipient email is not valid/);
    const history = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history;
    assert.deepEqual(history.slice(0, 2).map((h) => [h.channel, h.status]), [['email', 'failed'], ['email', 'sent']]);
    assert.equal((await tanod.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email', resident_id: resident.id })).status, 403);
  });

  test('consent records when it was given and by whom, and is cleared when withdrawn', async () => {
    const { resident } = await caseFor();
    let r = (await secretary.get(`/api/residents/${resident.id}`)).body.resident;
    assert.ok(r.consent_at);
    assert.equal(r.consent_by_name, 'Shirley Padilla');
    const { email, contact_no: mobile } = r;
    await secretary.put(`/api/residents/${resident.id}`).send({
      full_name: r.full_name, birthdate: r.birthdate, purok_id: r.purok_id, is_resident: true, id_type: r.id_type, id_number: r.id_number,
      email, contact_no: mobile, notify_ok: false,
    });
    r = (await secretary.get(`/api/residents/${resident.id}`)).body.resident;
    assert.equal(r.notify_ok, false);
    assert.equal(r.consent_at, null);
  });

  test('a reminder goes out the day before a hearing, only once', async () => {
    const { incident } = await caseFor();
    await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    const when = addMinutes(nowPH(), 30 * 60).slice(0, 16);
    assert.equal((await secretary.post(`/api/incidents/${incident.id}/hearings`).send({ scheduled_at: when, venue: 'Barangay Hall' })).status, 201);
    await flushNotifications();
    calls = [];
    const later = addMinutes(nowPH(), 7 * 60);
    assert.ok(sendDueReminders(later) >= 1);
    await flushNotifications();
    const mail = JSON.parse(calls.find((c) => c.url.includes('/v3.1/send')).body).Messages[0];
    assert.match(mail.TextPart, /Paalala po: bukas na ang pagdinig/);
    assert.match(mail.Subject, /Paalala sa pagdinig/);
    calls = [];
    sendDueReminders(later);
    await flushNotifications();
    assert.equal(calls.length, 0, 'not sent twice');
  });
});

describe('Message helpers', () => {
  test('every case event has a message; unknown events have none', () => {
    const incident = { blotter_no: 'BLT-2026-0001-AAAA', title: 'Noise', cfa_no: 'CFA-2026-0001' };
    for (const e of ['status:filed', 'status:under_mediation', 'status:settled', 'status:cfa_issued', 'status:endorsed_police', 'status:dismissed', 'hearing', 'id_verified', 'id_rejected', 'hearing_reminder', 'bring_id', 'visit_office']) {
      const m = buildMessage(incident, e, { scheduled_at: '2026-12-22 14:00' }, 'Ana');
      assert.ok(m.subject.includes('BLT-2026-0001-AAAA'), e);
      assert.equal(m.sms, undefined, e);
      assert.ok(m.text.startsWith('Magandang araw po, Ana.'), e);
    }
    assert.equal(buildMessage(incident, 'unknown'), null);
  });
});

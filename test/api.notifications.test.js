// Case updates for complainants: automatic email (Mailjet) and SMS (Twilio), consent, failures,
// and the texts or emails the secretary sends from their own phone. Mailjet and Twilio are
// replaced by a small local server, so no real message is ever sent by the tests.
import { loginAs, setupApp, validIncident } from '../test-support/harness.js';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';

const { flushNotifications, buildMessage, toE164, sendDueReminders } = await import('../src/services/notificationService.js');
const { addMinutes, nowPH } = await import('../src/utils/dates.js');

let tanod;
let secretary;
let fake;
let calls = [];
let failSms = false;

before(async () => {
  fake = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      calls.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body });
      if (req.url.includes('/Messages.json')) {
        res.writeHead(failSms ? 400 : 201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(failSms ? { message: "The 'To' number is not a valid phone number." } : { sid: 'SM123' }));
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ Messages: [{ Status: 'success' }] }));
      }
    });
  });
  await new Promise((r) => fake.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${fake.address().port}`;
  Object.assign(process.env, {
    MAILJET_API_KEY: 'mj-key', MAILJET_SECRET_KEY: 'mj-secret', MAIL_FROM_EMAIL: 'barangay@example.com', MAILJET_API_URL: `${base}/v3.1/send`,
    TWILIO_ACCOUNT_SID: 'AC123', TWILIO_AUTH_TOKEN: 'tw-token', TWILIO_FROM_NUMBER: '+15005550006', TWILIO_API_URL: base,
  });
  const app = await setupApp();
  [tanod, secretary] = await Promise.all([loginAs(app, 'tanod01'), loginAs(app, 'secretary01')]);
});
after(() => fake.close());
beforeEach(() => {
  calls = [];
  failSms = false;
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
  test('moving the case to mediation emails (Mailjet) and texts (Twilio) the complainant', async () => {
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

    const sms = calls.find((c) => c.url === '/2010-04-01/Accounts/AC123/Messages.json');
    assert.ok(sms, 'Twilio was called');
    const form = new URLSearchParams(sms.body);
    assert.equal(form.get('To'), '+639171234567');
    assert.equal(form.get('From'), '+15005550006');
    assert.match(form.get('Body'), new RegExp(incident.blotter_no));

    const history = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history;
    assert.deepEqual(history.filter((h) => h.event === 'status:under_mediation').map((h) => [h.channel, h.status]).sort(), [['email', 'sent'], ['sms', 'sent']]);
  });

  test('a hearing date is sent too', async () => {
    const { incident } = await caseFor();
    await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    await flushNotifications();
    calls = [];
    const res = await secretary.post(`/api/incidents/${incident.id}/hearings`).send({ scheduled_at: '2099-01-05 09:00', venue: 'Barangay Hall' });
    assert.equal(res.status, 201);
    await flushNotifications();
    const sms = new URLSearchParams(calls.find((c) => c.url.includes('Messages.json')).body).get('Body');
    assert.match(sms, /Jan 5, 2099, 9:00 AM/);
  });

  test('nothing is sent to a complainant who did not agree to receive updates', async () => {
    const { incident } = await caseFor({ consent: false });
    await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    await flushNotifications();
    assert.equal(calls.length, 0);
  });

  test('a failed text is logged as failed and does not undo the case update', async () => {
    const { incident } = await caseFor();
    failSms = true;
    const res = await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
    assert.equal(res.status, 200);
    assert.equal(res.body.incident.status, 'under_mediation');
    await flushNotifications();
    const sms = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history.find((h) => h.channel === 'sms');
    assert.equal(sms.status, 'failed');
    assert.match(sms.error, /not a valid phone number/);
  });

  test('without the keys, updates are logged as skipped and nothing leaves the server', async () => {
    const saved = { ...process.env };
    delete process.env.MAILJET_API_KEY;
    delete process.env.TWILIO_AUTH_TOKEN;
    try {
      const { incident } = await caseFor();
      await secretary.patch(`/api/incidents/${incident.id}/status`).send({ status: 'under_mediation' });
      await flushNotifications();
      assert.equal(calls.length, 0);
      const updates = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates;
      assert.deepEqual(updates.auto, { email: false, sms: false });
      assert.ok(updates.history.every((h) => h.status === 'skipped'));
    } finally {
      Object.assign(process.env, saved);
    }
  });
});

describe('Updates sent from the secretary\'s own phone', () => {
  test('the office logs a text it opened; tanods cannot; a missing email is refused', async () => {
    const { resident, incident } = await caseFor({ email: null });
    const body = { channel: 'sms_manual', resident_id: resident.id };
    assert.equal((await tanod.post(`/api/incidents/${incident.id}/notifications`).send(body)).status, 403);
    assert.equal((await secretary.post(`/api/incidents/${incident.id}/notifications`).send(body)).status, 201);
    const noEmail = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email_manual', resident_id: resident.id });
    assert.equal(noEmail.status, 400);
    const updates = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates;
    assert.equal(updates.history[0].status, 'opened');
    assert.equal(updates.recipients[0].mobile, '+639171234567');
    assert.match(updates.recipients[0].sms, /UPDATE - Naitala \(Filed\)/);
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
    const res = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'sms_manual', resident_id: resident.id, template: 'visit_office', body });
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

  test('Send now sends the edited email through Mailjet and records it as sent; a failed text says why', async () => {
    const { incident, resident } = await caseFor();
    calls = [];
    const body = 'Magandang araw po. Edited na update ng inyong blotter. Salamat po.';
    const res = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'email', resident_id: resident.id, subject: 'Update po', body });
    assert.equal(res.status, 201);
    assert.equal(res.body.status, 'sent');
    const mail = JSON.parse(calls.find((c) => c.url.includes('/v3.1/send')).body).Messages[0];
    assert.equal(mail.TextPart, body);
    assert.equal(mail.Subject, 'Update po');
    failSms = true;
    const sms = await secretary.post(`/api/incidents/${incident.id}/notifications`).send({ channel: 'sms', resident_id: resident.id });
    assert.equal(sms.status, 502);
    assert.match(sms.body.error, /Not sent/);
    const history = (await secretary.get(`/api/incidents/${incident.id}`)).body.incident.complainant_updates.history;
    assert.deepEqual(history.slice(0, 2).map((h) => [h.channel, h.status]), [['sms', 'failed'], ['email', 'sent']]);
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
    const sms = new URLSearchParams(calls.find((c) => c.url.includes('Messages.json')).body).get('Body');
    assert.match(sms, /Paalala po: bukas na ang pagdinig/);
    calls = [];
    sendDueReminders(later);
    await flushNotifications();
    assert.equal(calls.length, 0, 'not sent twice');
  });
});

describe('Message helpers', () => {
  test('toE164 turns PH mobile numbers into +63 format', () => {
    assert.equal(toE164('0917 123 4567'), '+639171234567');
    assert.equal(toE164('+639171234567'), '+639171234567');
    assert.equal(toE164('12345'), null);
  });
  test('every case event has a message; unknown events have none', () => {
    const incident = { blotter_no: 'BLT-2026-0001-AAAA', title: 'Noise', cfa_no: 'CFA-2026-0001' };
    for (const e of ['status:filed', 'status:under_mediation', 'status:settled', 'status:cfa_issued', 'status:endorsed_police', 'status:dismissed', 'hearing', 'id_verified', 'id_rejected', 'hearing_reminder', 'bring_id', 'visit_office']) {
      const m = buildMessage(incident, e, { scheduled_at: '2026-12-22 14:00' }, 'Ana');
      assert.ok(m.sms.includes('BLT-2026-0001-AAAA'), e);
      assert.ok(m.text.startsWith('Magandang araw po, Ana.'), e);
    }
    assert.equal(buildMessage(incident, 'unknown'), null);
  });
});

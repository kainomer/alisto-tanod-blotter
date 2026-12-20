// Case updates for complainants: an email (Mailjet) and a text message (Twilio) each time
// their case moves (mediation, hearing, settlement, certificate, ID check).
//
//   - Both services are optional. Without their keys nothing is sent and the update is
//     logged as "skipped", so the secretary can still text or email it from their phone.
//   - Sending never blocks or fails the request that caused it: it runs after the
//     response, and its result (sent / failed) is saved in the notifications table.
//   - Only the case status is sent, never the narrative or the other party's details
//     (Data Privacy Act, RA 10173).
import { config, BARANGAY } from '../config.js';
import { getDb } from '../db/index.js';
import { audit } from './auditService.js';
import { AppError, NotFoundError, ValidationError } from '../utils/errors.js';
import { nowPH } from '../utils/dates.js';

const pending = new Set();
const TIMEOUT_MS = 8000;

/** Which automatic channels are switched on (the keys are set on the server). */
export const deliveryStatus = () => ({ email: config.mailjet.enabled, sms: config.twilio.enabled });

/** 09171234567 or +639171234567 -> +639171234567 (the format Twilio needs). */
export function toE164(number) {
  const clean = String(number ?? '').replace(/[\s-]/g, '');
  if (/^\+639\d{9}$/.test(clean)) return clean;
  if (/^09\d{9}$/.test(clean)) return `+63${clean.slice(1)}`;
  return null;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** '2026-12-22 14:00' -> 'Dec 22, 2026, 2:00 PM' */
export function readableDateTime(value) {
  if (!value) return '';
  const [date, time = '00:00'] = value.split(' ');
  const [y, m, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}, ${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh < 12 ? 'AM' : 'PM'}`;
}

// What each case status means for the complainant, and what happens next.
const STATUS_INFO = {
  filed: { label: 'Naitala (Filed)', next: 'Susuriin ng opisina ng barangay ang inyong reklamo at ipapatawag ang kabilang panig para sa mediation.' },
  under_mediation: { label: 'Nasa mediation ng Punong Barangay', next: 'Hintayin po ang patawag (summons) na may petsa ng pagdinig.' },
  settled: { label: 'Naayos na (Amicable settlement)', next: 'May 10 araw ang bawat panig para tumutol kung may pandaraya, karahasan o pananakot.' },
  cfa_issued: { label: 'May Certificate to File Action', next: 'Maaari na po kayong magsampa ng kaso sa korte o sa piskal.' },
  endorsed_police: { label: 'Ini-endorse sa PNP', next: 'Makikipag-ugnayan po sa inyo ang PNP para sa tamang aksyon.' },
  dismissed: { label: 'Isinara (Dismissed)', next: 'Pumunta po sa barangay hall kung may tanong kayo.' },
};

const dateOnly = (value) => (value ? readableDateTime(value).split(', ').slice(0, 2).join(', ') : '');

/**
 * A blotter update in plain Filipino: what changed, the current status, the date of the last
 * change and the next step. Returns { subject, text, sms }, or null for an unknown event.
 *   from       the secretary's name when they send it; without it the message says it is automatic
 *   idPending  the complainant's ID is not yet verified (adds a reminder to bring one)
 */
export function buildMessage(incident, event, extra = {}, name = '', from = '', idPending = false) {
  const no = incident.blotter_no;
  const status = STATUS_INFO[incident.status] ?? { label: incident.status ?? '', next: '' };
  const when = readableDateTime(extra.scheduled_at);
  const venue = extra.venue || 'Barangay Hall';
  const headlines = {
    hearing: `Naka-iskedyul na po ang pagdinig ng inyong kaso: ${when}, sa ${venue}.`,
    hearing_reminder: `Paalala po: bukas na ang pagdinig ng inyong kaso, ${when}, sa ${venue}.`,
    id_verified: 'Na-verify na po ng barangay ang inyong valid ID. Maaari nang ituloy ang proseso ng inyong reklamo.',
    id_rejected: `Hindi po tinanggap ang ipinakitang ID${extra.note ? ` (${extra.note})` : ''}. Bumalik po sa barangay hall na may valid ID para maituloy ang inyong reklamo.`,
    bring_id: 'Para maituloy ang inyong reklamo, pakidala po ang isang valid ID (hal. PhilSys, driver\'s license, UMID o voter\'s ID) sa barangay hall, Lunes hanggang Biyernes, 8:00 AM hanggang 5:00 PM.',
    visit_office: 'Pakipunta po sa barangay hall tungkol sa inyong reklamo, Lunes hanggang Biyernes, 8:00 AM hanggang 5:00 PM. Dalhin po ang inyong blotter number.',
  };
  let headline;
  let smsHead;
  let next = '';
  if (event.startsWith('status:')) {
    const info = STATUS_INFO[event.slice(7)];
    if (!info) return null;
    headline = `Narito po ang pinakabagong update sa inyong blotter sa Barangay ${BARANGAY.name}.`;
    smsHead = `UPDATE - ${info.label}.`;
    next = info.next;
  } else if (headlines[event]) {
    headline = headlines[event];
    if (event === 'hearing' || event === 'hearing_reminder') next = 'Dumating po nang maaga at dalhin ang valid ID at anumang ebidensya.';
  } else {
    return null;
  }
  const idNote = idPending && !['id_verified', 'id_rejected', 'bring_id'].includes(event)
    ? 'Paalala: hindi pa po na-verify ang inyong valid ID. Dalhin po ito sa barangay hall para maituloy ang inyong reklamo.'
    : '';
  const greeting = name ? `Magandang araw po, ${name}.` : 'Magandang araw po.';
  const details = [
    `Blotter no.: ${no}`,
    incident.title ? `Reklamo: ${incident.title}` : '',
    `Status: ${status.label}`,
    incident.last_update ? `Huling update: ${dateOnly(incident.last_update)}` : '',
    next ? `Susunod na hakbang: ${next}` : '',
  ].filter(Boolean).join('\n');
  const signature = from
    ? `Lubos na gumagalang,\n${from}\nBarangay ${BARANGAY.name}, ${BARANGAY.municipality}, ${BARANGAY.province}`
    : `Barangay ${BARANGAY.name}, ${BARANGAY.municipality}, ${BARANGAY.province}\nAwtomatikong mensahe ito. Para sa mga tanong, pumunta po sa barangay hall.`;
  const subjectStart = event === 'hearing_reminder' ? 'Paalala sa pagdinig' : event === 'hearing' ? 'Petsa ng pagdinig' : 'Update sa inyong blotter';
  return {
    subject: `${subjectStart} ${no} - Status: ${status.label}`,
    text: [greeting, headline, details, idNote, signature].filter(Boolean).join('\n\n'),
    sms: [`Brgy. ${BARANGAY.name} blotter ${no}: ${smsHead ?? headline}`, smsHead ? '' : `Status: ${status.label}.`, next ? `Susunod: ${next}` : '', idNote ? 'Dalhin po ang valid ID.' : '', from ? `-${from}` : '']
      .filter(Boolean).join(' '),
  };
}

function findIncident(id) {
  const incident = getDb()
    .prepare(
      `SELECT i.id, i.blotter_no, i.title, i.status, i.cfa_no, i.voided_at,
              COALESCE((SELECT MAX(changed_at) FROM incident_status_history WHERE incident_id = i.id), i.created_at) AS last_update
       FROM incidents i WHERE i.id = ?`,
    )
    .get(id);
  if (!incident) throw new NotFoundError('Blotter entry');
  return incident;
}

/** Complainants of an entry with where to reach them (email on the resident record, mobile from either). */
export function complainantContacts(incidentId, onlyResidentId = null) {
  return getDb()
    .prepare(
      `SELECT x.full_name, x.resident_id, r.email, COALESCE(r.contact_no, x.contact_no) AS contact_no, COALESCE(r.notify_ok, 0) AS notify_ok,
              COALESCE(r.id_status, 'unverified') AS id_status
       FROM incident_parties x LEFT JOIN residents r ON r.id = x.resident_id
       WHERE x.incident_id = ? AND x.party_role = 'complainant' ${onlyResidentId ? 'AND x.resident_id = ?' : ''}
       ORDER BY x.id`,
    )
    .all(...(onlyResidentId ? [incidentId, onlyResidentId] : [incidentId]));
}

// ---------- The two outside services (HTTPS, so they work on Render's free plan) ----------
async function postJson(url, body, auth) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Basic ${auth}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/** Mailjet Send API v3.1 */
export async function sendEmail({ to, name, subject, text }) {
  const mj = config.mailjet;
  const auth = Buffer.from(`${mj.apiKey}:${mj.secretKey}`).toString('base64');
  const { ok, status, data } = await postJson(
    mj.apiUrl,
    { Messages: [{ From: { Email: mj.fromEmail, Name: mj.fromName }, To: [{ Email: to, Name: name }], Subject: subject, TextPart: text }] },
    auth,
  );
  const message = data?.Messages?.[0];
  if (!ok || message?.Status !== 'success') {
    const reason = message?.Errors?.[0]?.ErrorMessage ?? data?.ErrorMessage ?? `HTTP ${status}`;
    throw new Error(`Mailjet did not send it: ${reason}`);
  }
}

/** Twilio Messages API (form-encoded) */
export async function sendSms({ to, body }) {
  const tw = config.twilio;
  const auth = Buffer.from(`${tw.accountSid}:${tw.authToken}`).toString('base64');
  const res = await fetch(`${tw.apiBase}/2010-04-01/Accounts/${encodeURIComponent(tw.accountSid)}/Messages.json`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', Authorization: `Basic ${auth}` },
    body: new URLSearchParams({ To: to, From: tw.fromNumber, Body: body }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Twilio did not send it: ${data?.message ?? `HTTP ${res.status}`}`);
}

// ---------- Logging and sending ----------
function insertRow(row) {
  return getDb()
    .prepare(
      `INSERT INTO notifications (incident_id, resident_id, channel, event, recipient, subject, body, status, error, created_by, created_at, sent_at)
       VALUES (@incident_id, @resident_id, @channel, @event, @recipient, @subject, @body, @status, @error, @created_by, @created_at, @sent_at)`,
    )
    .run({ error: null, sent_at: null, subject: null, ...row }).lastInsertRowid;
}

function finish(id, status, error = null) {
  try {
    getDb().prepare('UPDATE notifications SET status = ?, error = ?, sent_at = ? WHERE id = ?').run(status, error, status === 'sent' ? nowPH() : null, id);
  } catch {
    // The database may be closed (server shutting down); the row stays "queued".
  }
}

function queue(id, send) {
  const job = send()
    .then(() => finish(id, 'sent'))
    .catch((err) => {
      console.error(`[notify] ${err.message}`);
      finish(id, 'failed', String(err.message).slice(0, 300));
    })
    .finally(() => pending.delete(job));
  pending.add(job);
}

/**
 * The secretary presses "Send now": the system sends the (possibly edited) message itself
 * through Mailjet or Twilio and waits for the answer, so the screen can say sent or failed.
 */
export async function sendNow(incidentId, { channel, resident_id: residentId, template, subject, body }, user) {
  const incident = findIncident(incidentId);
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  const on = deliveryStatus();
  if (channel === 'email' && !on.email) throw new AppError('Automatic email is off: the Mailjet keys are not set on the server', 409);
  if (channel === 'sms' && !on.sms) throw new AppError('Automatic text is off: the Twilio keys are not set on the server', 409);
  const person = complainantContacts(incidentId, residentId)[0];
  if (!person) throw new ValidationError('That person is not a complainant on this entry', [{ field: 'resident_id', message: 'Not a complainant here' }]);
  const recipient = channel === 'sms' ? toE164(person.contact_no) : person.email;
  if (!recipient) throw new ValidationError(channel === 'sms' ? 'No mobile number on record for this complainant' : 'No email on record for this complainant');
  const ready = templatesFor(incident, person, currentUpdate(incidentId), user.full_name);
  const chosen = ready.find((t) => t.key === template) ?? ready[0];
  const message = { subject: subject || chosen.subject, text: body || (channel === 'sms' ? chosen.sms : chosen.text) };
  const id = insertRow({
    incident_id: incidentId, resident_id: residentId, channel, event: chosen.key, recipient,
    subject: channel === 'email' ? message.subject : null, body: message.text, status: 'queued', created_by: user.id, created_at: nowPH(),
  });
  audit({ userId: user.id, action: `notify:${channel}`, entity: 'incident', entityId: incidentId, details: { resident_id: residentId } });
  try {
    if (channel === 'email') await sendEmail({ to: recipient, name: person.full_name, subject: message.subject, text: message.text });
    else await sendSms({ to: recipient, body: message.text });
    finish(id, 'sent');
    return { id, status: 'sent', recipient };
  } catch (err) {
    finish(id, 'failed', String(err.message).slice(0, 300));
    throw new AppError(`Not sent: ${err.message}`, 502);
  }
}

// ---------- Hearing reminders ----------
/**
 * The day before each hearing, remind the complainants (who agreed) by email and text.
 * Hearings scheduled less than a day ahead are skipped: the scheduling notice was enough.
 * Returns how many hearings were handled.
 */
export function sendDueReminders(now = nowPH()) {
  const db = getDb();
  const due = db
    .prepare(
      `SELECT h.id, h.incident_id, h.scheduled_at, h.venue FROM hearings h JOIN incidents i ON i.id = h.incident_id
       WHERE h.status = 'scheduled' AND h.reminder_sent_at IS NULL AND i.voided_at IS NULL
         AND h.scheduled_at > @now AND h.scheduled_at <= datetime(@now, '+24 hours')
         AND h.created_at < datetime(h.scheduled_at, '-24 hours')`,
    )
    .all({ now });
  const mark = db.prepare('UPDATE hearings SET reminder_sent_at = ? WHERE id = ?');
  for (const h of due) {
    mark.run(now, h.id);
    notifyComplainants(h.incident_id, 'hearing_reminder', { scheduled_at: h.scheduled_at, venue: h.venue });
  }
  return due.length;
}

/** Check for due reminders now and every 15 minutes while the server runs. */
export function scheduleHearingReminders() {
  const run = () => {
    try {
      const n = sendDueReminders();
      if (n) console.log(`[notify] sent reminders for ${n} hearing(s)`);
    } catch (err) {
      console.error(`[notify] reminder check failed: ${err.message}`);
    }
  };
  run();
  setInterval(run, 15 * 60 * 1000).unref();
}

/** Wait for every email and text still being sent (tests, and a clean shutdown). */
export const flushNotifications = () => Promise.allSettled([...pending]);

/**
 * Tell the complainants of an entry about an update, by email and text. Never throws:
 * a notice that cannot be sent must not undo the case update that caused it.
 */
export function notifyComplainants(incidentId, event, extra = {}, user = null, { onlyResidentId = null } = {}) {
  try {
    const incident = findIncident(incidentId);
    if (incident.voided_at) return;
    const on = deliveryStatus();
    const now = nowPH();
    // Only people who agreed to receive updates (consent, RA 10173) are sent anything.
    for (const person of complainantContacts(incidentId, onlyResidentId).filter((p) => p.notify_ok)) {
      const msg = buildMessage(incident, event, extra, person.full_name, '', person.id_status !== 'verified');
      if (!msg) return;
      const base = { incident_id: incidentId, resident_id: person.resident_id, event, created_by: user?.id ?? null, created_at: now };
      if (person.email) {
        const id = insertRow({ ...base, channel: 'email', recipient: person.email, subject: msg.subject, body: msg.text, status: on.email ? 'queued' : 'skipped', error: on.email ? null : 'Automatic email is off (Mailjet keys are not set)' });
        if (on.email) queue(id, () => sendEmail({ to: person.email, name: person.full_name, subject: msg.subject, text: msg.text }));
      }
      const mobile = toE164(person.contact_no);
      if (mobile) {
        const id = insertRow({ ...base, channel: 'sms', recipient: mobile, body: msg.sms, status: on.sms ? 'queued' : 'skipped', error: on.sms ? null : 'Automatic SMS is off (Twilio keys are not set)' });
        if (on.sms) queue(id, () => sendSms({ to: mobile, body: msg.sms }));
      }
    }
  } catch (err) {
    console.error(`[notify] could not prepare the update: ${err.message}`);
  }
}

/** The update that fits the case right now, for the secretary's "Text" and "Email" buttons. */
export function currentUpdate(incidentId) {
  const incident = findIncident(incidentId);
  const hearing = incident.status === 'under_mediation'
    ? getDb().prepare("SELECT scheduled_at, venue FROM hearings WHERE incident_id = ? AND status = 'scheduled' AND scheduled_at >= ? ORDER BY scheduled_at LIMIT 1").get(incidentId, nowPH())
    : null;
  const [event, extra] = hearing ? ['hearing', hearing] : [`status:${incident.status}`, {}];
  return { event, extra, incident };
}

const STATUS_TEMPLATE_LABEL = {
  'status:filed': 'Case recorded',
  'status:under_mediation': 'Now in mediation',
  'status:settled': 'Settled',
  'status:cfa_issued': 'Certificate to file action',
  'status:endorsed_police': 'Endorsed to the police',
  'status:dismissed': 'Case closed',
  hearing: 'Hearing schedule',
};

/**
 * Ready-made messages the secretary can pick from, already filled in for this person and
 * case. The first one is the update that fits the case right now.
 */
export function templatesFor(incident, person, current, from = '') {
  const list = [{ key: current.event, label: `Blotter update: ${STATUS_TEMPLATE_LABEL[current.event] ?? 'current status'}`, extra: current.extra }];
  if (current.event === 'hearing') list.push({ key: 'hearing_reminder', label: 'Hearing reminder (the day before)', extra: current.extra });
  if (person.id_status !== 'verified') list.push({ key: 'bring_id', label: 'Please bring a valid ID', extra: {} });
  list.push({ key: 'visit_office', label: 'Please come to the barangay hall', extra: {} });
  const idPending = person.id_status !== 'verified';
  return list.map(({ key, label, extra }) => ({ key, label, ...buildMessage(incident, key, extra, person.full_name, from, idPending) }));
}

/** Everything the office needs on the blotter entry: who to tell, the messages, and what was sent. */
export function updatesForIncident(incidentId, user = null) {
  const current = currentUpdate(incidentId);
  const { event, incident } = current;
  const from = user?.full_name ?? '';
  const recipients = complainantContacts(incidentId).map((p) => {
    const templates = templatesFor(incident, p, current, from);
    const first = templates[0];
    return {
      ...p, notify_ok: Boolean(p.notify_ok), mobile: toE164(p.contact_no), templates,
      subject: first?.subject ?? null, text: first?.text ?? null, sms: first?.sms ?? null,
    };
  });
  const history = getDb()
    .prepare(
      `SELECT n.id, n.channel, n.event, n.recipient, n.status, n.error, n.created_at, n.sent_at, u.full_name AS created_by_name
       FROM notifications n LEFT JOIN users u ON u.id = n.created_by WHERE n.incident_id = ? ORDER BY n.id DESC LIMIT 30`,
    )
    .all(incidentId);
  return { auto: deliveryStatus(), event, recipients, history };
}

/** The secretary opened a text or email on their own phone: keep a record of it. */
export function logManual(incidentId, { channel, resident_id: residentId, template, subject, body }, user) {
  const incident = findIncident(incidentId);
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  const person = complainantContacts(incidentId, residentId)[0];
  if (!person) throw new ValidationError('That person is not a complainant on this entry', [{ field: 'resident_id', message: 'Not a complainant here' }]);
  const recipient = channel === 'sms_manual' ? toE164(person.contact_no) : person.email;
  if (!recipient) throw new ValidationError(channel === 'sms_manual' ? 'No mobile number on record for this complainant' : 'No email on record for this complainant');
  // The message as the secretary sent it (they may have edited the ready-made one).
  const current = currentUpdate(incidentId);
  const ready = templatesFor(incident, person, current, user.full_name);
  const chosen = ready.find((t) => t.key === template) ?? ready[0];
  const id = insertRow({
    incident_id: incidentId, resident_id: residentId, channel, event: chosen.key, recipient,
    subject: channel === 'email_manual' ? subject || chosen.subject : null,
    body: body || (channel === 'sms_manual' ? chosen.sms : chosen.text),
    status: 'opened', created_by: user.id, created_at: nowPH(),
  });
  audit({ userId: user.id, action: `notify:${channel}`, entity: 'incident', entityId: incidentId, details: { resident_id: residentId } });
  return { id };
}

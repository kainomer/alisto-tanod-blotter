// Case updates by email (Mailjet) to both sides of a blotter entry each time the case moves
// (mediation, hearing, settlement, certificate): the complainant, who filed it, and the
// respondent, who is summoned to the same hearings (Katarungang Pambarangay). ID check
// notices go to complainants only.
//
//   - Mailjet is optional. Without its keys nothing is sent and the update is logged as
//     "skipped", so the secretary can still email it from their own email app.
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
export const deliveryStatus = () => ({ email: config.mailjet.enabled });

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

/** The same steps as the respondent (the person complained about) sees them. */
const RESPONDENT_NEXT = {
  filed: 'Ipapatawag po kayo ng barangay para sa mediation. Hintayin po ang summons.',
  under_mediation: 'Dumalo po sa itinakdang pagdinig sa barangay hall para maayos ang reklamo.',
  settled: 'Sundin po ang napagkasunduan. May 10 araw ang bawat panig para tumutol kung may pandaraya, karahasan o pananakot.',
  cfa_issued: 'Maaari nang magsampa ng kaso sa korte o sa piskal ang nagreklamo.',
  endorsed_police: 'Maaaring makipag-ugnayan po sa inyo ang PNP.',
  dismissed: 'Pumunta po sa barangay hall kung may tanong kayo.',
};

export const ROLE_LABELS = { complainant: 'Complainant', respondent: 'Respondent' };
const ID_EVENTS = ['id_verified', 'id_rejected', 'bring_id'];

const dateOnly = (value) => (value ? readableDateTime(value).split(', ').slice(0, 2).join(', ') : '');

/**
 * A blotter update in plain Filipino: what changed, the current status, the date of the last
 * change and the next step. Returns { subject, text }, or null for an unknown event.
 *   from       the secretary's name when they send it; without it the message says it is automatic
 *   idPending  the complainant's ID is not yet verified (adds a reminder to bring one)
 *   role       'complainant' (filed the complaint) or 'respondent' (the complaint is against them)
 */
export function buildMessage(incident, event, extra = {}, name = '', from = '', idPending = false, role = 'complainant') {
  if (role === 'respondent') return respondentMessage(incident, event, extra, name, from);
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
  let next = '';
  if (event.startsWith('status:')) {
    const info = STATUS_INFO[event.slice(7)];
    if (!info) return null;
    headline = `Narito po ang pinakabagong update sa inyong blotter sa Barangay ${BARANGAY.name}.`;
    next = info.next;
  } else if (headlines[event]) {
    headline = headlines[event];
    if (event === 'hearing' || event === 'hearing_reminder') next = 'Dumating po nang maaga at dalhin ang valid ID at anumang ebidensya.';
  } else {
    return null;
  }
  const idNote = idPending && !ID_EVENTS.includes(event)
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
  const signature = signatureFor(from);
  const subjectStart = event === 'hearing_reminder' ? 'Paalala sa pagdinig' : event === 'hearing' ? 'Petsa ng pagdinig' : 'Update sa inyong blotter';
  return {
    subject: `${subjectStart} ${no} - Status: ${status.label}`,
    text: [greeting, headline, details, idNote, signature].filter(Boolean).join('\n\n'),
  };
}

function signatureFor(from) {
  return from
    ? `Lubos na gumagalang,\n${from}\nBarangay ${BARANGAY.name}, ${BARANGAY.municipality}, ${BARANGAY.province}`
    : `Barangay ${BARANGAY.name}, ${BARANGAY.municipality}, ${BARANGAY.province}\nAwtomatikong mensahe ito. Para sa mga tanong, pumunta po sa barangay hall.`;
}

/**
 * The respondent's version: the same facts, worded for the person the complaint is about.
 * Never the complainant's contact details or the narrative. No ID notices.
 */
function respondentMessage(incident, event, extra, name, from) {
  const no = incident.blotter_no;
  const status = STATUS_INFO[incident.status] ?? { label: incident.status ?? '', next: '' };
  const when = readableDateTime(extra.scheduled_at);
  const venue = extra.venue || 'Barangay Hall';
  const absent = 'Dumating po nang maaga at dalhin ang valid ID. Kung hindi kayo dadalo nang walang sapat na dahilan, maaaring maglabas ang barangay ng Certificate to File Action laban sa inyo.';
  let headline;
  let next = '';
  if (event.startsWith('status:')) {
    if (!STATUS_INFO[event.slice(7)]) return null;
    headline = `Narito po ang pinakabagong update sa blotter sa Barangay ${BARANGAY.name} kung saan kayo ang inirereklamo (respondent).`;
    next = RESPONDENT_NEXT[event.slice(7)] ?? '';
  } else if (event === 'hearing') {
    headline = `Ipinapatawag po kayo sa pagdinig ng reklamo laban sa inyo: ${when}, sa ${venue}.`;
    next = absent;
  } else if (event === 'hearing_reminder') {
    headline = `Paalala po: bukas na ang pagdinig ng reklamo laban sa inyo, ${when}, sa ${venue}.`;
    next = absent;
  } else if (event === 'visit_office') {
    headline = 'Pakipunta po sa barangay hall tungkol sa reklamong naitala laban sa inyo, Lunes hanggang Biyernes, 8:00 AM hanggang 5:00 PM. Dalhin po ang blotter number na ito.';
  } else {
    return null;
  }
  const details = [
    `Blotter no.: ${no}`,
    incident.title ? `Reklamo laban sa inyo: ${incident.title}` : '',
    `Status: ${status.label}`,
    incident.last_update ? `Huling update: ${dateOnly(incident.last_update)}` : '',
    next ? `Susunod na hakbang: ${next}` : '',
  ].filter(Boolean).join('\n');
  const subjectStart = event === 'hearing_reminder' ? 'Paalala sa pagdinig' : event === 'hearing' ? 'Patawag sa pagdinig' : 'Update sa blotter';
  return {
    subject: `${subjectStart} ${no} - Status: ${status.label}`,
    text: [name ? `Magandang araw po, ${name}.` : 'Magandang araw po.', headline, details, signatureFor(from)].join('\n\n'),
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

/**
 * The people of an entry who can get updates, with where to reach them (the email on their
 * resident record): complainants first, then respondents. Witnesses never get updates.
 */
export function partyContacts(incidentId, { residentId = null, roles = ['complainant', 'respondent'] } = {}) {
  const params = { incident: incidentId, resident: residentId };
  const placeholders = roles.map((_, n) => `@role${n}`).join(', ');
  roles.forEach((r, n) => { params[`role${n}`] = r; });
  return getDb()
    .prepare(
      `SELECT x.id AS party_id, x.party_role, x.full_name, x.resident_id, r.email, COALESCE(r.contact_no, x.contact_no) AS contact_no,
              COALESCE(r.notify_ok, 0) AS notify_ok, COALESCE(r.id_status, 'unverified') AS id_status
       FROM incident_parties x LEFT JOIN residents r ON r.id = x.resident_id
       WHERE x.incident_id = @incident AND x.party_role IN (${placeholders}) ${residentId ? 'AND x.resident_id = @resident' : ''}
       ORDER BY CASE x.party_role WHEN 'complainant' THEN 0 ELSE 1 END, x.id`,
    )
    .all(params);
}

// ---------- Mailjet (HTTPS, so it works on Render's free plan) ----------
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

// ---------- Logging and sending ----------
function insertRow(row) {
  return getDb()
    .prepare(
      `INSERT INTO notifications (incident_id, resident_id, party_role, channel, event, recipient, subject, body, status, error, created_by, created_at, sent_at)
       VALUES (@incident_id, @resident_id, @party_role, @channel, @event, @recipient, @subject, @body, @status, @error, @created_by, @created_at, @sent_at)`,
    )
    .run({ error: null, sent_at: null, subject: null, party_role: null, ...row }).lastInsertRowid;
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

/** A complainant or respondent of the entry who has an email on record. */
function findRecipient(incidentId, residentId) {
  const person = partyContacts(incidentId, { residentId })[0];
  if (!person) throw new ValidationError('That person is not a complainant or respondent on this entry', [{ field: 'resident_id', message: 'Not a complainant or respondent here' }]);
  if (!person.email) throw new ValidationError(`No email on record for ${person.full_name}`);
  return person;
}

/**
 * The secretary presses "Send email now": the system sends the (possibly edited) message
 * through Mailjet and waits for the answer, so the screen can say sent or failed.
 */
export async function sendNow(incidentId, { channel, resident_id: residentId, template, subject, body }, user) {
  const incident = findIncident(incidentId);
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  const on = deliveryStatus();
  if (!on.email) throw new AppError('Automatic email is off: the Mailjet keys are not set on the server', 409);
  const person = findRecipient(incidentId, residentId);
  const recipient = person.email;
  const ready = templatesFor(incident, person, currentUpdate(incidentId), user.full_name);
  const chosen = ready.find((t) => t.key === template) ?? ready[0];
  const message = { subject: subject || chosen.subject, text: body || chosen.text };
  const id = insertRow({
    incident_id: incidentId, resident_id: residentId, party_role: person.party_role, channel, event: chosen.key, recipient,
    subject: message.subject, body: message.text, status: 'queued', created_by: user.id, created_at: nowPH(),
  });
  audit({ userId: user.id, action: `notify:${channel}`, entity: 'incident', entityId: incidentId, details: { resident_id: residentId } });
  try {
    await sendEmail({ to: recipient, name: person.full_name, subject: message.subject, text: message.text });
    finish(id, 'sent');
    return { id, status: 'sent', recipient };
  } catch (err) {
    finish(id, 'failed', String(err.message).slice(0, 300));
    throw new AppError(`Not sent: ${err.message}`, 502);
  }
}

// ---------- Hearing reminders ----------
/**
 * The day before each hearing, remind both sides (those who agreed) by email.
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
    notifyParties(h.incident_id, 'hearing_reminder', { scheduled_at: h.scheduled_at, venue: h.venue });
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

/** Wait for every email still being sent (tests, and a clean shutdown). */
export const flushNotifications = () => Promise.allSettled([...pending]);

/**
 * Email both sides of an entry about an update (ID notices: complainants only). Never
 * throws: a notice that cannot be sent must not undo the case update that caused it.
 */
export function notifyParties(incidentId, event, extra = {}, user = null, { onlyResidentId = null } = {}) {
  try {
    const incident = findIncident(incidentId);
    if (incident.voided_at) return;
    const on = deliveryStatus();
    const now = nowPH();
    // Only people who agreed to receive updates (consent, RA 10173) are sent anything.
    const roles = ID_EVENTS.includes(event) ? ['complainant'] : ['complainant', 'respondent'];
    for (const person of partyContacts(incidentId, { residentId: onlyResidentId, roles }).filter((p) => p.notify_ok)) {
      const msg = buildMessage(incident, event, extra, person.full_name, '', person.id_status !== 'verified', person.party_role);
      if (!msg) continue;
      const base = { incident_id: incidentId, resident_id: person.resident_id, party_role: person.party_role, event, created_by: user?.id ?? null, created_at: now };
      if (person.email) {
        const id = insertRow({ ...base, channel: 'email', recipient: person.email, subject: msg.subject, body: msg.text, status: on.email ? 'queued' : 'skipped', error: on.email ? null : 'Automatic email is off (Mailjet keys are not set)' });
        if (on.email) queue(id, () => sendEmail({ to: person.email, name: person.full_name, subject: msg.subject, text: msg.text }));
      }
    }
  } catch (err) {
    console.error(`[notify] could not prepare the update: ${err.message}`);
  }
}

/** The update that fits the case right now, for the secretary's "Email update" button. */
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
  const role = person.party_role ?? 'complainant';
  const first = role === 'respondent' && current.event === 'hearing' ? 'Summons to the hearing' : STATUS_TEMPLATE_LABEL[current.event] ?? 'current status';
  const list = [{ key: current.event, label: `Blotter update: ${first}`, extra: current.extra }];
  if (current.event === 'hearing') list.push({ key: 'hearing_reminder', label: 'Hearing reminder (the day before)', extra: current.extra });
  if (role === 'complainant' && person.id_status !== 'verified') list.push({ key: 'bring_id', label: 'Please bring a valid ID', extra: {} });
  list.push({ key: 'visit_office', label: 'Please come to the barangay hall', extra: {} });
  const idPending = person.id_status !== 'verified';
  return list.map(({ key, label, extra }) => ({ key, label, ...buildMessage(incident, key, extra, person.full_name, from, idPending, role) }));
}

/** Everything the office needs on the blotter entry: who to tell, the messages, and what was sent. */
export function updatesForIncident(incidentId, user = null) {
  const current = currentUpdate(incidentId);
  const { event, incident } = current;
  const from = user?.full_name ?? '';
  const recipients = partyContacts(incidentId).map((p) => {
    const templates = p.resident_id ? templatesFor(incident, p, current, from) : [];
    const first = templates[0];
    return {
      ...p, role_label: ROLE_LABELS[p.party_role], notify_ok: Boolean(p.notify_ok), templates,
      subject: first?.subject ?? null, text: first?.text ?? null,
    };
  });
  const history = getDb()
    .prepare(
      `SELECT n.id, n.channel, n.event, n.recipient, n.party_role, n.status, n.error, n.created_at, n.sent_at,
              r.full_name AS person_name, u.full_name AS created_by_name
       FROM notifications n LEFT JOIN users u ON u.id = n.created_by LEFT JOIN residents r ON r.id = n.resident_id
       WHERE n.incident_id = ? ORDER BY n.id DESC LIMIT 30`,
    )
    .all(incidentId);
  return { auto: deliveryStatus(), event, recipients, history };
}

/** The secretary opened the email in their own email app: keep a record of it. */
export function logManual(incidentId, { channel, resident_id: residentId, template, subject, body }, user) {
  const incident = findIncident(incidentId);
  if (incident.voided_at) throw new AppError('This blotter entry was voided', 409);
  const person = findRecipient(incidentId, residentId);
  const recipient = person.email;
  // The message as the secretary sent it (they may have edited the ready-made one).
  const current = currentUpdate(incidentId);
  const ready = templatesFor(incident, person, current, user.full_name);
  const chosen = ready.find((t) => t.key === template) ?? ready[0];
  const id = insertRow({
    incident_id: incidentId, resident_id: residentId, party_role: person.party_role, channel, event: chosen.key, recipient,
    subject: subject || chosen.subject,
    body: body || chosen.text,
    status: 'opened', created_by: user.id, created_at: nowPH(),
  });
  audit({ userId: user.id, action: `notify:${channel}`, entity: 'incident', entityId: incidentId, details: { resident_id: residentId } });
  return { id };
}

// ---------- The office's list of every email ----------
const EMAIL_SELECT = `SELECT n.id, n.incident_id, n.resident_id, n.party_role, n.channel, n.event, n.recipient, n.subject, n.status, n.error,
    n.created_at, n.sent_at, i.blotter_no, i.title AS incident_title, r.full_name AS person_name, u.full_name AS created_by_name
  FROM notifications n JOIN incidents i ON i.id = n.incident_id
  LEFT JOIN residents r ON r.id = n.resident_id LEFT JOIN users u ON u.id = n.created_by`;

const withLabels = (row) => ({ ...row, role_label: ROLE_LABELS[row.party_role] ?? null });

/** Every email sent (or tried) to complainants and respondents, newest first, with filters. */
export function listEmails({ q, status, role, page = 1, limit = 20 } = {}) {
  const where = [];
  const params = {};
  if (q) {
    where.push('(r.full_name LIKE @q OR n.recipient LIKE @q OR i.blotter_no LIKE @q OR n.subject LIKE @q)');
    params.q = `%${q.trim().replace(/\s+/g, ' ')}%`;
  }
  if (status) {
    where.push('n.status = @status');
    params.status = status;
  }
  if (role) {
    where.push('n.party_role = @role');
    params.role = role;
  }
  const sql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const db = getDb();
  const total = db.prepare(`SELECT COUNT(*) AS n FROM notifications n JOIN incidents i ON i.id = n.incident_id LEFT JOIN residents r ON r.id = n.resident_id ${sql}`).get(params).n;
  const data = db.prepare(`${EMAIL_SELECT} ${sql} ORDER BY n.id DESC LIMIT @limit OFFSET @offset`).all({ ...params, limit, offset: (page - 1) * limit }).map(withLabels);
  const counts = { sent: 0, failed: 0, skipped: 0, opened: 0, queued: 0 };
  for (const c of db.prepare('SELECT status, COUNT(*) AS n FROM notifications GROUP BY status').all()) counts[c.status] = c.n;
  return { data, counts, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

/** The emails one person received, for their resident page. */
export function emailsForResident(residentId, limit = 20) {
  return getDb().prepare(`${EMAIL_SELECT} WHERE n.resident_id = ? ORDER BY n.id DESC LIMIT ?`).all(residentId, limit).map(withLabels);
}

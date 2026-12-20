// Seed script: fills the database with realistic made-up sample data.
//   npm run seed           -> wipes and reseeds (local development)
//   automatic on startup   -> only when the database is empty (Render free tier)
// Sample data is generated relative to today's date, so the dashboard always
// shows activity for the current month. Every password is hashed (scrypt).
import { pathToFileURL } from 'node:url';
import { getDb, isEmpty, closeDb } from './index.js';
import { hashPassword } from '../utils/password.js';
import { addMinutes, nowPH } from '../utils/dates.js';
import { blotterNumber, shiftCode } from '../utils/codes.js';
import { shiftWindow, windowsOverlap } from '../services/patrolRules.js';
import {
  CATEGORY_WEIGHTS, DEMO_PASSWORD, FIRST_NAMES, LAST_NAMES, PATROL_OBSERVATIONS, PUROKS, TEMPLATES,
} from './seedData.js';

/** Small seeded random generator (mulberry32) so every seed run looks the same. */
function createRandom(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    weighted: (weights) => {
      const entries = Object.entries(weights);
      let roll = next() * entries.reduce((sum, [, w]) => sum + w, 0);
      for (const [key, w] of entries) {
        roll -= w;
        if (roll <= 0) return key;
      }
      return entries[0][0];
    },
  };
}

const TABLES_IN_DELETE_ORDER = [
  'audit_logs', 'sessions', 'login_failures', 'notifications', 'attachments', 'settlements', 'hearings',
  'patrol_entries', 'incident_status_history', 'incident_parties', 'incidents', 'residents',
  'patrol_members', 'patrol_shifts', 'users', 'puroks',
];

const dateOnly = (dateTime) => dateTime.slice(0, 10);
const shiftDays = (date, days) => dateOnly(addMinutes(`${date} 00:00`, days * 24 * 60));
const minTime = (a, b) => (a < b ? a : b);

function makePeople(rand, count, offset, usedNames) {
  const people = [];
  let i = 0;
  while (people.length < count) {
    const first = FIRST_NAMES[(i * 7 + offset) % FIRST_NAMES.length];
    const last = LAST_NAMES[(i * 11 + offset * 3) % LAST_NAMES.length];
    const name = `${first} ${last}`;
    i += 1;
    if (usedNames.has(name)) continue;
    usedNames.add(name);
    people.push(name);
  }
  return people;
}

/**
 * Seed the database.
 * @param {{ reset?: boolean, anchor?: string, log?: Function }} options
 */
export async function seedDatabase({ reset = false, anchor = nowPH(), log = console.log } = {}) {
  const db = getDb();
  if (!reset && !isEmpty()) return { skipped: true };
  const rand = createRandom(20261205);

  // ---- Users: hash every password (each gets its own random salt) in parallel ----
  const usedNames = new Set();
  const plan = [
    // A barangay has one Punong Barangay. The other 19 names are still drawn (and skipped below)
    // so the random sequence, and therefore the rest of the sample data, stays the same.
    ...makePeople(rand, 20, 1, usedNames).map((n, i) => ({ full_name: n, role: 'captain', username: `captain${String(i + 1).padStart(2, '0')}`, status: 'active', skip: i > 0 })),
    ...makePeople(rand, 20, 5, usedNames).map((n, i) => ({ full_name: n, role: 'secretary', username: `secretary${String(i + 1).padStart(2, '0')}`, status: 'active' })),
    ...makePeople(rand, 24, 9, usedNames).map((n, i) => ({
      full_name: n,
      role: 'tanod',
      username: `tanod${String(i + 1).padStart(2, '0')}`,
      status: i < 20 ? 'active' : i < 23 ? 'pending' : 'disabled',
    })),
  ];
  const hashes = await Promise.all(plan.map(() => hashPassword(DEMO_PASSWORD)));

  const run = db.transaction(() => {
    if (reset) for (const table of TABLES_IN_DELETE_ORDER) db.prepare(`DELETE FROM ${table}`).run();

    // ---- Puroks ----
    const insertPurok = db.prepare('INSERT INTO puroks (code, name, landmark, lat, lng) VALUES (?, ?, ?, ?, ?)');
    const puroks = PUROKS.map((p) => {
      const [lat, lng] = p.points[0];
      const id = Number(insertPurok.run(p.code, p.name, p.landmark, lat, lng).lastInsertRowid);
      return { ...p, id, lat, lng };
    });

    // ---- Users ----
    const insertUser = db.prepare(
      `INSERT INTO users (full_name, username, email, phone, role, badge_no, purok_id, status, password_hash, last_login_at, created_at, updated_at)
       VALUES (@full_name, @username, @email, @phone, @role, @badge_no, @purok_id, @status, @password_hash, @last_login_at, @created_at, @created_at)`,
    );
    let tanodBadge = 0;
    const users = plan.map((u, index) => {
      const isTanod = u.role === 'tanod';
      const createdAt = u.status === 'pending' ? addMinutes(anchor, -rand.int(60, 4000)) : addMinutes(anchor, -rand.int(200, 400) * 1440);
      const row = {
        ...u,
        email: `${u.username}@bolasi.example`,
        phone: `0917555${String(index + 1).padStart(4, '0')}`,
        badge_no: isTanod ? `BLS-T-${String(++tanodBadge).padStart(3, '0')}` : null,
        purok_id: puroks[index % puroks.length].id,
        password_hash: hashes[index],
        last_login_at: u.status === 'active' && rand.chance(0.7) ? addMinutes(anchor, -rand.int(30, 20000)) : null,
        created_at: createdAt,
      };
      if (u.skip) return null;
      row.id = Number(insertUser.run(row).lastInsertRowid);
      return row;
    }).filter(Boolean);
    const byRole = (role) => users.filter((u) => u.role === role && u.status === 'active');
    const tanods = byRole('tanod');
    const secretaries = byRole('secretary');
    const captain = byRole('captain')[0];
    const mainSecretary = secretaries[0];

    // ---- Patrol shifts (last 60 days plus the next 2 days) ----
    const anchorDate = dateOnly(anchor);
    const teams = [];
    for (let t = 0; t < 6; t++) teams.push(tanods.filter((_, i) => i % 6 === t));
    const insertShift = db.prepare(
      `INSERT INTO patrol_shifts (shift_code, shift_date, shift_type, starts_at, ends_at, leader_id, route, status, remarks,
         started_at, ended_at, created_by, created_at, updated_at)
       VALUES (@shift_code, @shift_date, @shift_type, @starts_at, @ends_at, @leader_id, @route, @status, @remarks,
         @started_at, @ended_at, @created_by, @created_at, @created_at)`,
    );
    const insertMember = db.prepare('INSERT INTO patrol_members (shift_id, user_id) VALUES (?, ?)');
    const shifts = [];
    let teamIndex = 0;
    for (let d = -60; d <= 2; d++) {
      const date = shiftDays(anchorDate, d);
      const weekday = new Date(`${date}T00:00:00Z`).getUTCDay();
      const types = ['night'];
      if (weekday === 5 || weekday === 6) types.push('graveyard');
      if (weekday === 0) types.unshift('day');
      for (const type of types) {
        const window = shiftWindow(date, type);
        const team = teams[teamIndex++ % teams.length];
        const members = team.slice(0, rand.int(2, team.length));
        let status = 'scheduled';
        if (window.ends_at <= anchor) status = rand.chance(0.05) ? 'cancelled' : 'completed';
        else if (window.starts_at <= anchor) status = 'ongoing';
        const route = [...new Set(Array.from({ length: rand.int(3, 5) }, () => rand.pick(puroks).id))];
        const startedAt = status === 'completed' || status === 'ongoing' ? minTime(addMinutes(window.starts_at, rand.int(0, 10)), anchor) : null;
        const endedAt = status === 'completed' ? minTime(addMinutes(window.ends_at, rand.int(0, 15)), anchor) : null;
        const shift = {
          shift_code: shiftCode(date, type, `S${String(shifts.length + 1).padStart(3, '0')}`),
          shift_date: date,
          shift_type: type,
          ...window,
          leader_id: members[0].id,
          route: route.join(','),
          status,
          remarks: status === 'cancelled' ? 'Cancelled due to heavy rain (typhoon signal no. 1)' : null,
          started_at: startedAt,
          ended_at: endedAt,
          created_by: rand.chance(0.6) ? mainSecretary.id : rand.pick(secretaries).id,
          created_at: addMinutes(window.starts_at, -rand.int(1440, 4320)),
          members,
          entries: [],
        };
        shift.id = Number(insertShift.run(shift).lastInsertRowid);
        for (const m of members) insertMember.run(shift.id, m.id);
        shifts.push(shift);
      }
    }

    // ---- Incidents (about 5 months back, more of them recent) ----
    const insertIncident = db.prepare(
      `INSERT INTO incidents (blotter_no, category, title, narrative, incident_at, purok_id, location_detail, lat, lng, status,
         action_taken, patrol_shift_id, recorded_by, created_at, updated_at)
       VALUES (@blotter_no, @category, @title, @narrative, @incident_at, @purok_id, @location_detail, @lat, @lng, @status,
         @action_taken, @patrol_shift_id, @recorded_by, @created_at, @updated_at)`,
    );
    const insertParty = db.prepare(
      `INSERT INTO incident_parties (incident_id, party_role, full_name, age, sex, address, contact_no)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertHistory = db.prepare(
      `INSERT INTO incident_status_history (incident_id, from_status, to_status, remarks, changed_by, changed_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const personName = () => `${rand.pick(FIRST_NAMES)} ${rand.pick(LAST_NAMES)}`;
    const eveningHours = [6, 9, 11, 13, 15, 17, 18, 19, 20, 20, 21, 21, 22, 22, 23, 23, 0, 1, 2];

    const drafts = [];
    const anchorDay = Number(anchorDate.slice(8, 10));
    const total = 72;
    for (let k = 0; k < total; k++) {
      // The first few are forced into the current month so the dashboard is never empty.
      const daysAgo = k < Math.min(8, anchorDay) ? rand.int(0, anchorDay - 1) : Math.floor(rand.next() ** 1.4 * 150);
      let incidentAt = `${shiftDays(anchorDate, -daysAgo)} ${String(rand.pick(eveningHours)).padStart(2, '0')}:${String(rand.int(0, 59)).padStart(2, '0')}`;
      if (incidentAt > addMinutes(anchor, -90)) incidentAt = addMinutes(anchor, -rand.int(90, 600));
      drafts.push({ incidentAt, daysAgo: Math.max(0, Math.round((Date.parse(anchor.replace(' ', 'T')) - Date.parse(incidentAt.replace(' ', 'T'))) / 86400000)) });
    }
    drafts.sort((a, b) => a.incidentAt.localeCompare(b.incidentAt));

    const sequenceByYear = {};
    const incidents = [];
    for (const draft of drafts) {
      const category = rand.weighted(CATEGORY_WEIGHTS);
      const [title, template] = rand.pick(TEMPLATES[category]);
      const purok = rand.pick(puroks);
      const place = rand.pick(purok.places);
      const complainant = personName();
      let respondent = personName();
      while (respondent === complainant) respondent = personName();
      const narrative = template
        .replaceAll('{c}', complainant)
        .replaceAll('{r}', respondent)
        .replaceAll('{place}', place)
        .replaceAll('{purok}', purok.name);

      const shift = shifts.find(
        (s) => (s.status === 'completed' || s.status === 'ongoing') && windowsOverlap(s, { starts_at: draft.incidentAt, ends_at: addMinutes(draft.incidentAt, 1) }),
      );
      const recorder = shift && rand.chance(0.8) ? rand.pick(shift.members) : rand.chance(0.7) ? rand.pick(tanods) : rand.pick(secretaries);
      const createdAt = minTime(addMinutes(draft.incidentAt, rand.int(20, 120)), anchor);

      // Status path based on how old the case is.
      const path = ['filed'];
      if (draft.daysAgo >= 2 && rand.chance(draft.daysAgo > 10 ? 0.85 : 0.5)) path.push('under_mediation');
      if (draft.daysAgo > 10) {
        const roll = rand.next();
        if (path.includes('under_mediation')) {
          if (roll < 0.62) path.push('settled');
          else if (roll < 0.8) path.push('endorsed_police');
          else if (roll < 0.88) path.push('dismissed');
        } else if (roll < 0.3) path.push('dismissed');
        else if (roll < 0.75) path.push('endorsed_police');
      }
      const finalStatus = path.at(-1);
      const actionTaken = {
        settled: 'Parties signed an amicable settlement before the Lupon. Respondent agreed to the terms.',
        endorsed_police: 'No settlement reached. Certificate to file action issued and case endorsed to the San Fabian PNP station.',
        dismissed: 'Complainant withdrew the complaint after the parties talked.',
      }[finalStatus] ?? (finalStatus === 'under_mediation' ? 'Parties invited to a mediation meeting at the barangay hall.' : null);

      const year = Number(draft.incidentAt.slice(0, 4));
      sequenceByYear[year] = (sequenceByYear[year] ?? 0) + 1;
      const pinned = rand.chance(0.85);
      // Pin near a real road point of the purok (within about 15 m), never in the sea or river.
      const [pinLat, pinLng] = rand.pick(purok.points);
      const incident = {
        blotter_no: blotterNumber(year, sequenceByYear[year], `S${String(incidents.length + 1).padStart(3, '0')}`.slice(-4)),
        category,
        title,
        narrative,
        incident_at: draft.incidentAt,
        purok_id: purok.id,
        location_detail: `${place.charAt(0).toUpperCase()}${place.slice(1)}, ${purok.name}`,
        lat: pinned ? Number((pinLat + (rand.next() - 0.5) * 0.0003).toFixed(6)) : null,
        lng: pinned ? Number((pinLng + (rand.next() - 0.5) * 0.0003).toFixed(6)) : null,
        status: finalStatus,
        action_taken: actionTaken,
        patrol_shift_id: shift?.id ?? null,
        recorded_by: recorder.id,
        created_at: createdAt,
        updated_at: createdAt,
      };

      // Status history with realistic gaps; never later than "now".
      const steps = [{ from: null, to: 'filed', by: recorder.id, at: createdAt, remarks: 'Entry recorded in the blotter' }];
      let at = createdAt;
      for (let s = 1; s < path.length; s++) {
        at = minTime(addMinutes(at, rand.int(1, 4) * 1440 + rand.int(0, 300)), anchor);
        const to = path[s];
        const by = to === 'endorsed_police' || to === 'dismissed' ? captain.id : rand.chance(0.7) ? mainSecretary.id : rand.pick(secretaries).id;
        steps.push({ from: path[s - 1], to, by, at, remarks: to === 'under_mediation' ? 'Summons issued for mediation meeting' : actionTaken });
      }
      incident.updated_at = at;
      incident.id = Number(insertIncident.run(incident).lastInsertRowid);
      for (const step of steps) insertHistory.run(incident.id, step.from, step.to, step.remarks, step.by, step.at);

      // Parties: complainant, usually a respondent, sometimes a witness.
      const age = () => rand.int(19, 74);
      const sex = () => rand.pick(['M', 'F']);
      const address = `${purok.name}, Bolasi, San Fabian, Pangasinan`;
      const phone = () => (rand.chance(0.7) ? `0918555${String(rand.int(0, 9999)).padStart(4, '0')}` : null);
      insertParty.run(incident.id, 'complainant', complainant, age(), sex(), address, phone());
      if (!['lost_found', 'other'].includes(category)) insertParty.run(incident.id, 'respondent', respondent, age(), sex(), `${rand.pick(puroks).name}, Bolasi, San Fabian, Pangasinan`, phone());
      if (rand.chance(0.45)) insertParty.run(incident.id, 'witness', personName(), age(), sex(), address, phone());

      if (shift) shift.entries.push({ at: draft.incidentAt, type: 'incident', purok: purok.id, text: `Responded to: ${title.toLowerCase()} (${incident.blotter_no}).`, incidentId: incident.id, by: recorder.id });
      incidents.push(incident);
    }

    // ---- Patrol log entries ----
    const insertEntry = db.prepare(
      `INSERT INTO patrol_entries (shift_id, logged_at, purok_id, entry_type, observation, incident_id, logged_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    let entryCount = 0;
    for (const shift of shifts) {
      if (shift.status !== 'completed' && shift.status !== 'ongoing') continue;
      const latest = minTime(shift.ends_at, addMinutes(anchor, -5));
      const routeIds = shift.route.split(',').map(Number);
      const wanted = shift.status === 'ongoing' ? 2 : rand.int(2, 4);
      for (let e = 0; e < wanted; e++) {
        const loggedAt = addMinutes(shift.starts_at, Math.round(((e + 1) / (wanted + 1)) * 480) + rand.int(-15, 15));
        if (loggedAt > latest) break;
        const type = rand.weighted({ routine: 6, observation: 3, assistance: 2 });
        shift.entries.push({ at: loggedAt, type, purok: rand.pick(routeIds), text: rand.pick(PATROL_OBSERVATIONS[type]), incidentId: null, by: rand.pick(shift.members).id });
      }
      for (const entry of shift.entries.sort((a, b) => a.at.localeCompare(b.at))) {
        insertEntry.run(shift.id, entry.at, entry.purok, entry.type, entry.text, entry.incidentId, entry.by, entry.at);
        entryCount += 1;
      }
    }

    // ---- Lupon (no random numbers here, so the rest of the sample data stays the same) ----
    // Cases that entered mediation more than 3 weeks ago were settled before the Punong Barangay;
    // the ones still in mediation get their 15-day clock and a hearing in the coming days.
    const kpStart = (id) => db.prepare("SELECT MAX(changed_at) AS at FROM incident_status_history WHERE incident_id = ? AND to_status = 'under_mediation'").get(id).at;
    const settleTerms = 'Parties signed an amicable settlement before the Punong Barangay. Respondent agreed to the terms.';
    let hearingDay = 1;
    for (const inc of db.prepare("SELECT id, recorded_by FROM incidents WHERE status = 'under_mediation' ORDER BY id").all()) {
      const started = kpStart(inc.id);
      if (addMinutes(started, 21 * 1440) < anchor) {
        const at = addMinutes(started, 6 * 1440);
        db.prepare("UPDATE incidents SET status = 'settled', action_taken = ?, updated_at = ? WHERE id = ?").run(settleTerms, at, inc.id);
        insertHistory.run(inc.id, 'under_mediation', 'settled', settleTerms, mainSecretary.id, at);
      } else {
        db.prepare("UPDATE incidents SET kp_stage = 'mediation', kp_started_at = ? WHERE id = ?").run(started, inc.id);
        const when = `${addMinutes(anchor, hearingDay * 1440).slice(0, 10)} ${hearingDay % 2 ? '09:00' : '14:00'}`;
        db.prepare(
          `INSERT INTO hearings (incident_id, stage, scheduled_at, venue, notes, created_by, created_at)
           VALUES (?, 'mediation', ?, 'Barangay Hall', 'First mediation meeting', ?, ?)`,
        ).run(inc.id, when, mainSecretary.id, started);
        hearingDay = (hearingDay % 5) + 1;
      }
    }
    // Every settled case has its kasunduan; old ones are past the 10-day repudiation period.
    for (const inc of db.prepare("SELECT id, action_taken FROM incidents WHERE status = 'settled'").all()) {
      const at = db.prepare("SELECT MAX(changed_at) AS at FROM incident_status_history WHERE incident_id = ? AND to_status = 'settled'").get(inc.id).at;
      db.prepare(
        `INSERT INTO settlements (incident_id, stage, terms, agreed_at, repudiation_until, recorded_by, created_at)
         VALUES (?, 'mediation', ?, ?, ?, ?, ?)`,
      ).run(inc.id, inc.action_taken ?? settleTerms, at, addMinutes(at, 10 * 1440), mainSecretary.id, at);
    }

    // ---- Residents (no random numbers, so the rest of the sample data stays the same) ----
    // Every complainant gets one resident record (same name = same person in the sample
    // data), and respondents or witnesses with that name are linked too, so the office can
    // track all of a person's entries. Complainants of cases that moved past "filed" were
    // verified; some newer ones still wait for their ID to be checked.
    const ID_SAMPLES = [
      ['philsys', (n) => `${String(1000 + n * 37).padStart(4, '0')}-${String(5000 + n * 91).slice(-4)}-${String(2000 + n * 53).slice(-4)}-${String(7000 + n * 13).slice(-4)}`],
      ['drivers_license', (n) => `A01-${String(10 + (n % 80)).padStart(2, '0')}-${String(100000 + n * 431).slice(-6)}`],
      ['voters', (n) => `0155-${String(1000 + n * 29).slice(-4)}A-${String(10000 + n * 77).slice(-5)}`],
      ['umid', (n) => `CRN-0111-${String(1000000 + n * 1789).slice(-7)}-${n % 10}`],
      ['postal', (n) => `PRN ${String(100000000 + n * 7919).slice(-9)}`],
      ['barangay', (n) => `BOL-${String(2020 + (n % 6))}-${String(n * 7).padStart(4, '0')}`],
    ];
    const complainantRows = db
      .prepare(
        `SELECT x.id, x.full_name, x.age, x.sex, x.address, x.contact_no, i.id AS incident_id, i.status, i.purok_id,
                i.recorded_by, i.created_at
         FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
         WHERE x.party_role = 'complainant' ORDER BY i.created_at, x.id`,
      )
      .all();
    const insertResident = db.prepare(
      `INSERT INTO residents (full_name, birthdate, sex, contact_no, address, purok_id, is_resident, id_type, id_number,
         id_status, verified_by, verified_at, created_by, created_at, updated_at)
       VALUES (@full_name, @birthdate, @sex, @contact_no, @address, @purok_id, 1, @id_type, @id_number,
         @id_status, @verified_by, @verified_at, @created_by, @created_at, @created_at)`,
    );
    const residentByName = new Map();
    for (const row of complainantRows) {
      let resident = residentByName.get(row.full_name);
      if (!resident) {
        const n = residentByName.size + 1;
        const year = Number(anchorDate.slice(0, 4)) - (row.age ?? 40);
        const birthdate = `${year}-${String((n % 12) + 1).padStart(2, '0')}-${String((n % 28) + 1).padStart(2, '0')}`;
        const [idType, idNumber] = ID_SAMPLES[n % ID_SAMPLES.length];
        resident = {
          full_name: row.full_name, birthdate, sex: row.sex, contact_no: row.contact_no, address: row.address, purok_id: row.purok_id,
          // Every fifth newer complainant has not shown an ID yet; others wait for the office to check it.
          id_type: n % 5 === 0 ? null : idType,
          id_number: n % 5 === 0 ? null : idNumber(n),
          id_status: 'unverified', verified_by: null, verified_at: null,
          created_by: row.recorded_by, created_at: row.created_at, statuses: [],
        };
        residentByName.set(row.full_name, resident);
      }
      resident.statuses.push(row.status);
      resident.parties = [...(resident.parties ?? []), row.id];
    }
    let residentNo = 0;
    for (const r of residentByName.values()) {
      residentNo += 1;
      const movedOn = r.statuses.some((st) => st !== 'filed');
      if (movedOn || (r.id_type && residentNo % 3 !== 0)) {
        if (!r.id_type) [r.id_type, r.id_number] = [ID_SAMPLES[0][0], ID_SAMPLES[0][1](residentNo + 500)];
        r.id_status = 'verified';
        r.verified_by = residentNo % 4 === 0 ? captain.id : mainSecretary.id;
        r.verified_at = minTime(addMinutes(r.created_at, 25), anchor);
      }
      r.id = Number(insertResident.run(r).lastInsertRowid);
      for (const partyId of r.parties) db.prepare('UPDATE incident_parties SET resident_id = ? WHERE id = ?').run(r.id, partyId);
    }
    const linkByName = db.prepare("UPDATE incident_parties SET resident_id = ? WHERE party_role != 'complainant' AND full_name = ?");
    for (const r of residentByName.values()) linkByName.run(r.id, r.full_name);

    // ---- Audit trail ----
    const insertAudit = db.prepare(
      'INSERT INTO audit_logs (user_id, action, entity, entity_id, details, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    const auditRows = [
      ...incidents.map((i) => [i.recorded_by, 'create', 'incident', i.id, JSON.stringify({ blotter_no: i.blotter_no }), i.created_at]),
      ...shifts.map((s) => [s.created_by, 'create', 'patrol', s.id, null, s.created_at]),
      ...users.filter((u) => u.last_login_at).map((u) => [u.id, 'login', 'user', u.id, null, u.last_login_at]),
      ...users.filter((u) => u.status === 'pending').map((u) => [u.id, 'register', 'user', u.id, null, u.created_at]),
      ...[...residentByName.values()].filter((r) => r.verified_at).map((r) => [r.verified_by, 'resident:id_verified', 'resident', r.id, null, r.verified_at]),
    ].sort((a, b) => a[5].localeCompare(b[5]));
    for (const row of auditRows) insertAudit.run(...row);

    return {
      puroks: puroks.length,
      users: users.length,
      usersByRole: { captain: 1, secretary: 20, tanod: plan.filter((p) => p.role === 'tanod').length },
      incidents: incidents.length,
      parties: db.prepare('SELECT COUNT(*) AS n FROM incident_parties').get().n,
      residents: residentByName.size,
      statusHistory: db.prepare('SELECT COUNT(*) AS n FROM incident_status_history').get().n,
      patrolShifts: shifts.length,
      patrolEntries: entryCount,
      auditLogs: auditRows.length,
    };
  });

  const counts = run();
  log(`[seed] Sample data loaded: ${JSON.stringify(counts)}`);
  log(`[seed] Every sample account uses the password: ${DEMO_PASSWORD}`);
  return counts;
}

// Run directly: `npm run seed` (Promise chain with then/catch/finally).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  seedDatabase({ reset: true })
    .then(() => console.log('[seed] Done.'))
    .catch((err) => {
      console.error('[seed] Failed:', err);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}

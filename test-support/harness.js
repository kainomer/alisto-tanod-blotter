// Test helpers. Importing this file FIRST sets a test environment: an in-memory
// SQLite database (fresh for every test file, because node --test runs each file
// in its own process), no log files, and a fixed session secret.
process.env.NODE_ENV = 'test';
process.env.DB_PATH = ':memory:';
process.env.SESSION_SECRET = 'test-secret-not-for-production';
process.env.LOG_TO_FILE = 'false';
process.env.DEMO_MODE = 'true';

import assert from 'node:assert/strict';
import request from 'supertest';

const { createApp } = await import('../src/app.js');
const { seedDatabase } = await import('../src/db/seed.js');
const { addMinutes, nowPH } = await import('../src/utils/dates.js');
const { shiftWindow } = await import('../src/services/patrolRules.js');

export const PASSWORD = 'Bolasi@2026';

/** Seed the in-memory database with the normal sample data and build the Express app. */
export async function setupApp() {
  await seedDatabase({ reset: true, log: () => {} });
  return createApp();
}

/** Log in and return a supertest agent that keeps the session cookie. */
export async function loginAs(app, username, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ username, password });
  assert.equal(res.status, 200, `login as ${username} failed: ${JSON.stringify(res.body)}`);
  return agent;
}

/** A valid blotter entry body; override any field. */
export function validIncident(overrides = {}) {
  return {
    category: 'noise',
    title: 'Loud videoke past 10 PM',
    narrative: 'Residents complained about loud videoke near the chapel. Tanods asked the owner to lower the volume.',
    incident_at: addMinutes(nowPH(), -60),
    purok_id: 3,
    location_detail: 'Near the chapel',
    lat: 16.1456,
    lng: 120.4261,
    action_taken: 'Owner reminded of the noise ordinance',
    parties: [
      { party_role: 'complainant', full_name: 'Pedro Santos', age: 45, sex: 'M', contact_no: '09171234567', address: 'Purok 3' },
      { party_role: 'respondent', full_name: 'Jose Rizal Cruz', age: 38, sex: 'M' },
    ],
    ...overrides,
  };
}

/**
 * Record and verify the ID of every complainant still waiting on a blotter entry, the way the
 * secretary does at the desk, so the case can move on to mediation. Returns the entry again.
 */
export async function verifyComplainants(office, incident) {
  for (const w of incident.id_check.waiting) {
    const { resident } = (await office.get(`/api/residents/${w.resident_id}`)).body;
    const body = { ...resident, purok_id: resident.purok_id ?? 3, id_type: resident.id_type ?? 'philsys', id_number: resident.id_number ?? `1234-5678-${String(w.resident_id).padStart(4, '0')}` };
    for (const key of Object.keys(body)) if (body[key] === null) delete body[key];
    assert.equal((await office.put(`/api/residents/${w.resident_id}`).send(body)).status, 200);
    assert.equal((await office.post(`/api/residents/${w.resident_id}/verification`).send({ decision: 'verified' })).status, 200);
  }
  return (await office.get(`/api/incidents/${incident.id}`)).body.incident;
}

/** The shift slot (date + type) that contains the current time. */
export function currentShiftSlot(now = nowPH()) {
  const today = now.slice(0, 10);
  const yesterday = addMinutes(`${today} 00:00`, -1440).slice(0, 10);
  const candidates = [
    { shift_date: today, shift_type: 'day' },
    { shift_date: today, shift_type: 'night' },
    { shift_date: today, shift_type: 'graveyard' },
    { shift_date: yesterday, shift_type: 'graveyard' },
  ];
  return candidates.find((c) => {
    const w = shiftWindow(c.shift_date, c.shift_type);
    return w.starts_at <= now && now < w.ends_at;
  });
}

export { request, nowPH, addMinutes };

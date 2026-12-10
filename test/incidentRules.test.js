import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  allowedNextStatuses, canEditIncident, checkTransition, coordinatesProblem, incidentTimeProblem, partiesProblem,
} from '../src/services/incidentRules.js';

const center = { lat: 16.1484, lng: 120.423 };

describe('checkTransition (case status workflow)', () => {
  test('secretary can move a filed case to mediation', () => {
    assert.equal(checkTransition('filed', 'under_mediation', 'secretary'), null);
  });
  test('a tanod cannot change case status (403)', () => {
    assert.equal(checkTransition('filed', 'under_mediation', 'tanod').status, 403);
  });
  test('only the captain endorses to the police', () => {
    assert.equal(checkTransition('under_mediation', 'endorsed_police', 'secretary', 'No settlement reached').status, 403);
    assert.equal(checkTransition('under_mediation', 'endorsed_police', 'captain', 'No settlement reached'), null);
  });
  test('closed cases cannot go back to filed (400)', () => {
    assert.equal(checkTransition('settled', 'filed', 'captain').status, 400);
    assert.equal(checkTransition('dismissed', 'under_mediation', 'captain').status, 400);
  });
  test('remarks are required to settle; boundary is 5 characters', () => {
    assert.match(checkTransition('under_mediation', 'settled', 'secretary', 'abcd').message, /Remarks are required/);
    assert.equal(checkTransition('under_mediation', 'settled', 'secretary', 'abcde'), null);
  });
  test('unknown or same status is rejected', () => {
    assert.equal(checkTransition('filed', 'closed', 'captain').status, 400);
    assert.equal(checkTransition('filed', 'filed', 'captain').status, 400);
  });
});

describe('allowedNextStatuses', () => {
  test('captain sees three choices for a filed case', () => {
    assert.deepEqual(allowedNextStatuses('filed', 'captain').map((s) => s.value), ['under_mediation', 'endorsed_police', 'dismissed']);
  });
  test('nobody can move an endorsed case', () => {
    assert.deepEqual(allowedNextStatuses('endorsed_police', 'captain'), []);
  });
});

describe('canEditIncident', () => {
  const tanod = { id: 7, role: 'tanod' };
  test('a tanod edits their own filed entry', () => {
    assert.equal(canEditIncident({ status: 'filed', recorded_by: 7 }, tanod), true);
  });
  test('a tanod cannot edit someone else’s entry or one under mediation', () => {
    assert.equal(canEditIncident({ status: 'filed', recorded_by: 8 }, tanod), false);
    assert.equal(canEditIncident({ status: 'under_mediation', recorded_by: 7 }, tanod), false);
  });
  test('closed cases are read-only even for the captain', () => {
    assert.equal(canEditIncident({ status: 'settled', recorded_by: 1 }, { id: 1, role: 'captain' }), false);
  });
});

describe('incidentTimeProblem', () => {
  const now = '2026-12-05 20:00';
  test('a past time is fine', () => assert.equal(incidentTimeProblem('2026-12-05 19:00', now), null));
  test('a future time is rejected', () => assert.match(incidentTimeProblem('2026-12-06 08:00', now), /future/));
  test('boundary: 5 minutes ahead is allowed for clock drift, 6 is not', () => {
    assert.equal(incidentTimeProblem('2026-12-05 20:05', now), null);
    assert.match(incidentTimeProblem('2026-12-05 20:06', now), /future/);
  });
});

describe('partiesProblem', () => {
  test('one complainant is enough', () => assert.equal(partiesProblem([{ party_role: 'complainant' }]), null));
  test('needs a complainant', () => assert.match(partiesProblem([{ party_role: 'witness' }]), /complainant/));
  test('boundary: 10 parties pass, 11 fail, 0 fail', () => {
    const many = (n) => Array.from({ length: n }, () => ({ party_role: 'complainant' }));
    assert.equal(partiesProblem(many(10)), null);
    assert.match(partiesProblem(many(11)), /at most 10/);
    assert.match(partiesProblem([]), /at least one/i);
  });
});

describe('coordinatesProblem', () => {
  test('no pin is allowed', () => assert.equal(coordinatesProblem(null, null, center), null));
  test('a pin needs both numbers', () => assert.match(coordinatesProblem(16.1, null, center), /both/));
  test('pins outside San Fabian are rejected; exactly at the limit is allowed', () => {
    assert.match(coordinatesProblem(14.5995, 120.9842, center), /outside/); // Manila
    assert.equal(coordinatesProblem(center.lat + 0.08, center.lng, center), null);
  });
});

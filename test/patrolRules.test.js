import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  checkShiftTransition, entryTimeProblem, membersProblem, patrolHours, shiftWindow, windowsOverlap,
} from '../src/services/patrolRules.js';

const shift = { status: 'scheduled', leader_id: 1, memberIds: [1, 2], starts_at: '2026-12-05 22:00', ends_at: '2026-12-06 06:00' };
const member = { id: 2, role: 'tanod' };

describe('shiftWindow', () => {
  test('graveyard shift ends the next morning', () => {
    assert.deepEqual(shiftWindow('2026-12-31', 'graveyard'), { starts_at: '2026-12-31 22:00', ends_at: '2027-01-01 06:00' });
  });
  test('day shift is 6 AM to 2 PM', () => {
    assert.deepEqual(shiftWindow('2026-12-05', 'day'), { starts_at: '2026-12-05 06:00', ends_at: '2026-12-05 14:00' });
  });
  test('unknown shift type throws', () => assert.throws(() => shiftWindow('2026-12-05', 'lunch'), RangeError));
});

describe('windowsOverlap', () => {
  test('night and graveyard shifts touch but do not overlap (boundary)', () => {
    assert.equal(windowsOverlap(shiftWindow('2026-12-05', 'night'), shiftWindow('2026-12-05', 'graveyard')), false);
  });
  test('the same slot overlaps', () => {
    assert.equal(windowsOverlap(shiftWindow('2026-12-05', 'night'), shiftWindow('2026-12-05', 'night')), true);
  });
});

describe('membersProblem (buddy system)', () => {
  test('two tanods with the leader included is fine', () => assert.equal(membersProblem([1, 2], 1), null));
  test('one tanod alone is rejected', () => assert.match(membersProblem([1], 1), /at least 2/));
  test('leader must be a member and no duplicates', () => {
    assert.match(membersProblem([1, 2], 3), /leader/);
    assert.match(membersProblem([1, 1, 2], 1), /twice/);
  });
  test('boundary: 8 members pass, 9 fail', () => {
    assert.equal(membersProblem([1, 2, 3, 4, 5, 6, 7, 8], 1), null);
    assert.match(membersProblem([1, 2, 3, 4, 5, 6, 7, 8, 9], 1), /at most 8/);
  });
});

describe('checkShiftTransition', () => {
  test('a member starts the patrol when it is time', () => {
    assert.equal(checkShiftTransition(shift, 'ongoing', member, 0, '2026-12-05 21:50'), null);
  });
  test('cannot start more than 2 hours early; exactly 2 hours is allowed', () => {
    assert.equal(checkShiftTransition(shift, 'ongoing', member, 0, '2026-12-05 19:59').status, 400);
    assert.equal(checkShiftTransition(shift, 'ongoing', member, 0, '2026-12-05 20:00'), null);
  });
  test('a tanod who is not a member gets 403; only officers cancel', () => {
    assert.equal(checkShiftTransition(shift, 'ongoing', { id: 9, role: 'tanod' }, 0, '2026-12-05 22:00').status, 403);
    assert.equal(checkShiftTransition(shift, 'cancelled', member).status, 403);
    assert.equal(checkShiftTransition(shift, 'cancelled', { id: 50, role: 'secretary' }), null);
  });
  test('completing needs at least one log entry', () => {
    const ongoing = { ...shift, status: 'ongoing' };
    assert.equal(checkShiftTransition(ongoing, 'completed', member, 0).status, 400);
    assert.equal(checkShiftTransition(ongoing, 'completed', member, 1), null);
  });
  test('completed patrols cannot be restarted', () => {
    assert.equal(checkShiftTransition({ ...shift, status: 'completed' }, 'ongoing', member).status, 400);
  });
});

describe('entryTimeProblem', () => {
  test('inside the shift is fine', () => assert.equal(entryTimeProblem(shift, '2026-12-06 01:15'), null));
  test('boundary: 30 minutes early is allowed, 31 is not', () => {
    assert.equal(entryTimeProblem(shift, '2026-12-05 21:30'), null);
    assert.match(entryTimeProblem(shift, '2026-12-05 21:29'), /within the shift/);
  });
});

describe('patrolHours', () => {
  test('adds completed shifts only, using real start and end times', () => {
    const shifts = [
      { status: 'completed', starts_at: '2026-12-01 14:00', ends_at: '2026-12-01 22:00', started_at: '2026-12-01 14:10', ended_at: '2026-12-01 22:10' },
      { status: 'completed', starts_at: '2026-12-02 22:00', ends_at: '2026-12-03 06:00' },
      { status: 'cancelled', starts_at: '2026-12-03 14:00', ends_at: '2026-12-03 22:00' },
    ];
    assert.equal(patrolHours(shifts), 16);
  });
  test('no shifts means zero hours', () => assert.equal(patrolHours([]), 0));
});

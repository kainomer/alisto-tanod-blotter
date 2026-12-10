import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMinutes, isValidDate, isValidMonth, lastMonths, minutesBetween, monthLabel, monthRange, normalizeDateTime, nowPH,
} from '../src/utils/dates.js';

describe('normalizeDateTime', () => {
  test('accepts the datetime-local format from the browser', () => {
    assert.equal(normalizeDateTime('2026-12-05T09:44'), '2026-12-05 09:44');
  });
  test('rejects impossible dates and times', () => {
    assert.equal(normalizeDateTime('2026-02-30 10:00'), null);
    assert.equal(normalizeDateTime('2026-12-05 24:00'), null);
    assert.equal(normalizeDateTime('yesterday'), null);
  });
  test('boundary: last minute of the year is valid', () => {
    assert.equal(normalizeDateTime('2026-12-31 23:59'), '2026-12-31 23:59');
  });
});

describe('isValidDate / isValidMonth', () => {
  test('leap day only exists in leap years', () => {
    assert.equal(isValidDate('2028-02-29'), true);
    assert.equal(isValidDate('2026-02-29'), false);
  });
  test('month must be 01 to 12', () => {
    assert.equal(isValidMonth('2026-12'), true);
    assert.equal(isValidMonth('2026-13'), false);
    assert.equal(isValidMonth('2026-00'), false);
  });
});

describe('monthRange', () => {
  test('returns first and last day of the month', () => {
    assert.deepEqual(monthRange('2026-11'), { from: '2026-11-01', to: '2026-11-30', days: 30 });
  });
  test('boundary: February of a leap year has 29 days', () => {
    assert.equal(monthRange('2028-02').days, 29);
  });
  test('throws for an invalid month', () => {
    assert.throws(() => monthRange('2026-13'), /Invalid month/);
  });
});

describe('addMinutes / minutesBetween', () => {
  test('crosses midnight and the new year', () => {
    assert.equal(addMinutes('2026-12-31 23:30', 60), '2027-01-01 00:30');
  });
  test('negative minutes go back in time', () => {
    assert.equal(addMinutes('2026-12-01 00:10', -20), '2026-11-30 23:50');
  });
  test('minutesBetween of the graveyard shift is 8 hours', () => {
    assert.equal(minutesBetween('2026-12-05 22:00', '2026-12-06 06:00'), 480);
  });
  test('throws for a bad value', () => {
    assert.throws(() => addMinutes('not a date', 5), RangeError);
  });
});

describe('nowPH, lastMonths, monthLabel', () => {
  test('nowPH converts UTC to Philippine time (UTC+8)', () => {
    assert.equal(nowPH(new Date('2026-12-05T16:30:00Z')), '2026-12-06 00:30');
  });
  test('lastMonths wraps across years', () => {
    assert.deepEqual(lastMonths('2026-01', 3), ['2025-11', '2025-12', '2026-01']);
  });
  test('monthLabel spells the month', () => {
    assert.equal(monthLabel('2026-12'), 'December 2026');
  });
});

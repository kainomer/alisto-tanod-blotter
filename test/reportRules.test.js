import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMonthlySummary, countBy, percent, percentChange } from '../src/services/reportRules.js';

const incidents = [
  { category: 'noise', status: 'settled', purok_name: 'Purok 1', incident_at: '2026-11-06 21:30' },
  { category: 'noise', status: 'filed', purok_name: 'Purok 1', incident_at: '2026-11-13 22:15' },
  { category: 'theft', status: 'endorsed_police', purok_name: 'Purok 2', incident_at: '2026-11-20 09:00' },
  { category: 'animal', status: 'under_mediation', purok_name: 'Purok 1', incident_at: '2026-11-27 23:05' },
];

describe('percent and percentChange', () => {
  test('rounds to one decimal', () => assert.equal(percent(1, 3), 33.3));
  test('boundary: zero total does not divide by zero', () => assert.equal(percent(0, 0), 0));
  test('change from last month', () => {
    assert.equal(percentChange(15, 10), 50);
    assert.equal(percentChange(5, 10), -50);
    assert.equal(percentChange(5, 0), null);
    assert.equal(percentChange(0, 0), 0);
  });
});

describe('countBy', () => {
  test('counts and sorts biggest first', () => {
    assert.deepEqual(countBy(incidents, (i) => i.purok_name), [
      { key: 'Purok 1', count: 3 },
      { key: 'Purok 2', count: 1 },
    ]);
  });
});

describe('buildMonthlySummary', () => {
  const summary = buildMonthlySummary({
    month: '2026-11',
    incidents,
    previousTotal: 2,
    puroks: [{ name: 'Purok 1' }, { name: 'Purok 2' }, { name: 'Purok 3' }],
    shifts: [{ status: 'completed', starts_at: '2026-11-01 14:00', ends_at: '2026-11-01 22:00' }, { status: 'cancelled' }],
    entryCount: 5,
  });
  test('totals and settlement rate', () => {
    assert.equal(summary.totals.incidents, 4);
    assert.equal(summary.totals.open, 2);
    assert.equal(summary.totals.settled, 1);
    assert.equal(summary.totals.settlementRate, 25);
    assert.equal(summary.totals.changeFromPreviousMonth, 100);
  });
  test('groups by category and purok, including puroks with zero', () => {
    assert.deepEqual(summary.byCategory[0], { value: 'noise', label: 'Noise disturbance', count: 2 });
    assert.deepEqual(summary.byPurok.at(-1), { name: 'Purok 3', count: 0 });
    assert.equal(summary.highlights.hotspot.name, 'Purok 1');
  });
  test('daily array has one slot per day of the month (boundary: 30 days in November)', () => {
    assert.equal(summary.daily.length, 30);
    assert.equal(summary.daily[5].count, 1); // Nov 6
  });
  test('busiest day and time block', () => {
    assert.equal(summary.highlights.busiestDay.label, 'Friday'); // Nov 6, 13, 20, 27 are Fridays
    assert.equal(summary.highlights.busiestTime.label, 'Evening (6 PM to 12 AM)');
    assert.equal(summary.patrols.hours, 8);
  });
  test('an empty month gives zeros, not errors', () => {
    const empty = buildMonthlySummary({ month: '2026-02', incidents: [] });
    assert.equal(empty.totals.incidents, 0);
    assert.equal(empty.totals.settlementRate, 0);
    assert.equal(empty.highlights.topCategory, null);
    assert.equal(empty.daily.length, 28);
  });
  test('invalid month throws', () => assert.throws(() => buildMonthlySummary({ month: '2026-13', incidents: [] }), RangeError));
});

// Monthly incident summary: pure computation over rows already loaded from the
// database. Uses loops, objects, reduce/map/filter/sort and Object.entries.
import { CATEGORIES, STATUSES, categoryLabel, statusLabel } from './incidentRules.js';
import { patrolHours } from './patrolRules.js';
import { monthRange } from '../utils/dates.js';

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME_BLOCKS = [
  { label: 'Late night (12 AM to 6 AM)', from: 0, to: 6 },
  { label: 'Morning (6 AM to 12 PM)', from: 6, to: 12 },
  { label: 'Afternoon (12 PM to 6 PM)', from: 12, to: 18 },
  { label: 'Evening (6 PM to 12 AM)', from: 18, to: 24 },
];

/** Count items by a key function: [{ key, count }], biggest first. */
export function countBy(items, keyFn) {
  const counts = {};
  for (const item of items) {
    const key = keyFn(item);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return Object.entries(counts)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
}

/** Percent with one decimal; 0 when the total is 0 (no division by zero). */
export function percent(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 1000) / 10;
}

/** Percent change from previous to current; null when there is nothing to compare. */
export function percentChange(current, previous) {
  if (!previous) return current ? null : 0;
  return Math.round(((current - previous) / previous) * 1000) / 10;
}

function weekdayOf(dateText) {
  const [y, m, d] = dateText.slice(0, 10).split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

function timeBlockOf(dateTime) {
  const hour = Number(dateTime.slice(11, 13));
  return TIME_BLOCKS.find((b) => hour >= b.from && hour < b.to)?.label ?? 'Unknown';
}

/**
 * @param {object} input
 * @param {string} input.month 'YYYY-MM'
 * @param {object[]} input.incidents rows with category, status, purok_name, incident_at
 * @param {object[]} input.shifts patrol shift rows
 * @param {number} input.entryCount number of patrol log entries in the month
 * @param {number} input.previousTotal number of incidents in the previous month
 * @param {object[]} input.puroks all puroks (so puroks with zero incidents still show)
 */
export function buildMonthlySummary({ month, incidents, shifts = [], entryCount = 0, previousTotal = 0, puroks = [] }) {
  const { days } = monthRange(month);
  const total = incidents.length;

  const byCategory = CATEGORIES.map((c) => ({
    value: c.value,
    label: c.label,
    count: incidents.filter((i) => i.category === c.value).length,
  }))
    .filter((c) => c.count > 0)
    .sort((a, b) => b.count - a.count);

  const byStatus = STATUSES.map((s) => ({
    value: s.value,
    label: s.label,
    count: incidents.filter((i) => i.status === s.value).length,
  }));

  const purokCounts = countBy(incidents, (i) => i.purok_name);
  const byPurok = (puroks.length ? puroks.map((p) => p.name) : purokCounts.map((p) => p.key))
    .map((name) => ({ name, count: purokCounts.find((p) => p.key === name)?.count ?? 0 }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const daily = Array.from({ length: days }, (_, index) => ({ day: index + 1, count: 0 }));
  for (const incident of incidents) {
    const day = Number(incident.incident_at.slice(8, 10));
    if (daily[day - 1]) daily[day - 1].count += 1;
  }

  const statusCount = (value) => byStatus.find((s) => s.value === value).count;
  const settled = statusCount('settled');
  const endorsed = statusCount('endorsed_police');
  const open = statusCount('filed') + statusCount('under_mediation');
  const busiestDay = countBy(incidents, (i) => weekdayOf(i.incident_at))[0] ?? null;
  const busiestTime = countBy(incidents, (i) => timeBlockOf(i.incident_at))[0] ?? null;
  const topCategory = byCategory[0] ?? null;

  const completedShifts = shifts.filter((s) => s.status === 'completed').length;
  const cancelledShifts = shifts.filter((s) => s.status === 'cancelled').length;

  return {
    month,
    totals: {
      incidents: total,
      open,
      settled,
      endorsed,
      dismissed: statusCount('dismissed'),
      cfaIssued: statusCount('cfa_issued'),
      settlementRate: percent(settled, total),
      changeFromPreviousMonth: percentChange(total, previousTotal),
      previousMonthIncidents: previousTotal,
    },
    byCategory,
    byStatus,
    byPurok,
    daily,
    highlights: {
      topCategory: topCategory ? { label: categoryLabel(topCategory.value), count: topCategory.count } : null,
      busiestDay: busiestDay ? { label: busiestDay.key, count: busiestDay.count } : null,
      busiestTime: busiestTime ? { label: busiestTime.key, count: busiestTime.count } : null,
      hotspot: byPurok[0]?.count ? byPurok[0] : null,
    },
    patrols: {
      shifts: shifts.length,
      completed: completedShifts,
      cancelled: cancelledShifts,
      hours: patrolHours(shifts),
      logEntries: entryCount,
    },
  };
}

export { statusLabel };

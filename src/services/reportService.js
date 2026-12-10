// Reports: monthly incident summary, dashboard numbers and the CSV export.
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '../db/index.js';
import { BARANGAY, ROOT } from '../config.js';
import { currentMonthPH, lastMonths, monthLabel, monthRange, nowPH, todayPH } from '../utils/dates.js';
import { toCsv } from '../utils/csv.js';
import { buildMonthlySummary } from './reportRules.js';
import { listAllIncidents, listLuponDeadlines, listUpcomingHearings } from './incidentService.js';
import { categoryLabel, statusLabel } from './incidentRules.js';

const EXPORT_DIR = path.join(ROOT, 'exports');

function previousMonth(month) {
  return lastMonths(month, 2)[0];
}

export function getMonthlySummary(month) {
  const { from, to } = monthRange(month);
  const db = getDb();
  const incidents = listAllIncidents({ from, to });
  const shifts = db.prepare('SELECT * FROM patrol_shifts WHERE shift_date BETWEEN ? AND ?').all(from, to);
  const entryCount = db
    .prepare(`SELECT COUNT(*) AS n FROM patrol_entries WHERE logged_at BETWEEN ? AND ?`)
    .get(`${from} 00:00`, `${to} 23:59`).n;
  const prev = monthRange(previousMonth(month));
  const previousTotal = db
    .prepare('SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND incident_at BETWEEN ? AND ?')
    .get(`${prev.from} 00:00`, `${prev.to} 23:59`).n;
  const puroks = db.prepare('SELECT id, name FROM puroks ORDER BY id').all();
  return {
    ...buildMonthlySummary({ month, incidents, shifts, entryCount, previousTotal, puroks }),
    monthLabel: monthLabel(month),
    barangay: BARANGAY,
    generatedAt: nowPH(),
    incidents,
  };
}

export function getDashboard(user) {
  const db = getDb();
  const month = currentMonthPH();
  const { from, to } = monthRange(month);
  const today = todayPH();
  const count = (sql, ...params) => db.prepare(sql).get(...params).n;

  const months = lastMonths(month, 6);
  const trend = months.map((m) => {
    const r = monthRange(m);
    return {
      month: m,
      label: monthLabel(m).slice(0, 3),
      count: count('SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND incident_at BETWEEN ? AND ?', `${r.from} 00:00`, `${r.to} 23:59`),
      // Patrol shifts that actually went out (completed or on duty) in that month.
      patrols: count(`SELECT COUNT(*) AS n FROM patrol_shifts WHERE status IN ('completed', 'ongoing') AND shift_date BETWEEN ? AND ?`, r.from, r.to),
    };
  });

  // This month's cases by outcome, and patrol shifts done vs planned (for the security status rings).
  const monthArgs = [`${from} 00:00`, `${to} 23:59`];
  const security = {
    totalReports: count('SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND incident_at BETWEEN ? AND ?', ...monthArgs),
    resolved: count(`SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND status = 'settled' AND incident_at BETWEEN ? AND ?`, ...monthArgs),
    pending: count(`SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND status IN ('filed', 'under_mediation') AND incident_at BETWEEN ? AND ?`, ...monthArgs),
    patrolsDone: count(`SELECT COUNT(*) AS n FROM patrol_shifts WHERE status IN ('completed', 'ongoing') AND shift_date BETWEEN ? AND ?`, from, to),
    patrolsPlanned: count(`SELECT COUNT(*) AS n FROM patrol_shifts WHERE status <> 'cancelled' AND shift_date BETWEEN ? AND ?`, from, to),
  };

  // Latest things that happened: new blotter entries, status changes and patrol log entries.
  // A tanod sees only their own entries and logs, like the rest of their dashboard.
  const mine = user.role === 'tanod';
  const activity = db
    .prepare(
      `SELECT * FROM (
         SELECT 'filed' AS kind, i.id AS ref_id, i.title AS title, i.blotter_no AS ref, i.created_at AS at
           FROM incidents i WHERE i.voided_at IS NULL ${mine ? 'AND i.recorded_by = @me' : ''}
         UNION ALL
         SELECT h.to_status AS kind, i.id, i.title, i.blotter_no, h.changed_at
           FROM incident_status_history h JOIN incidents i ON i.id = h.incident_id
          WHERE h.from_status IS NOT NULL AND i.voided_at IS NULL ${mine ? 'AND i.recorded_by = @me' : ''}
         UNION ALL
         SELECT 'patrol', s.id, e.observation, s.shift_code, e.logged_at
           FROM patrol_entries e JOIN patrol_shifts s ON s.id = e.shift_id
          ${mine ? 'WHERE e.logged_by = @me' : ''}
       ) WHERE at <= @now ORDER BY at DESC LIMIT 5`,
    )
    .all({ me: user.id, now: nowPH() });

  const recent = db
    .prepare(
      `SELECT i.id, i.blotter_no, i.title, i.category, i.status, i.incident_at, p.name AS purok_name
       FROM incidents i JOIN puroks p ON p.id = i.purok_id
       WHERE i.voided_at IS NULL ${user.role === 'tanod' ? 'AND i.recorded_by = @me' : ''}
       ORDER BY i.incident_at DESC LIMIT 6`,
    )
    .all({ me: user.id })
    .map((r) => ({ ...r, category_label: categoryLabel(r.category), status_label: statusLabel(r.status) }));

  const activePatrols = db
    .prepare(
      `SELECT s.id, s.shift_code, s.shift_type, s.status, s.starts_at, s.ends_at, u.full_name AS leader_name,
         (SELECT COUNT(*) FROM patrol_members m WHERE m.shift_id = s.id) AS member_count
       FROM patrol_shifts s JOIN users u ON u.id = s.leader_id
       WHERE s.status = 'ongoing' OR (s.status = 'scheduled' AND s.shift_date BETWEEN ? AND date(?, '+1 day'))
       ORDER BY CASE s.status WHEN 'ongoing' THEN 0 ELSE 1 END, s.starts_at LIMIT 6`,
    )
    .all(today, today);

  const byCategory = db
    .prepare(
      `SELECT category, COUNT(*) AS count FROM incidents WHERE voided_at IS NULL AND incident_at BETWEEN ? AND ?
       GROUP BY category ORDER BY count DESC LIMIT 5`,
    )
    .all(`${from} 00:00`, `${to} 23:59`)
    .map((r) => ({ ...r, label: categoryLabel(r.category) }));

  // For a tanod: the patrol shift they are on right now, or their next one today/tomorrow.
  const myShift =
    user.role === 'tanod'
      ? db
          .prepare(
            `SELECT s.id, s.shift_code, s.shift_type, s.status, s.starts_at, s.ends_at
             FROM patrol_shifts s JOIN patrol_members m ON m.shift_id = s.id
             WHERE m.user_id = ? AND (s.status = 'ongoing' OR (s.status = 'scheduled' AND s.shift_date BETWEEN ? AND date(?, '+1 day')))
             ORDER BY CASE s.status WHEN 'ongoing' THEN 0 ELSE 1 END, s.starts_at LIMIT 1`,
          )
          .get(user.id, today, today) ?? null
      : undefined;

  // Secretary and captain: Lupon cases nearest their legal deadline, and coming hearings.
  const lupon = user.role === 'tanod' ? undefined : { deadlines: listLuponDeadlines(6), hearings: listUpcomingHearings(5) };

  return {
    month,
    monthLabel: monthLabel(month),
    myShift,
    lupon,
    stats: {
      incidentsThisMonth: count('SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND incident_at BETWEEN ? AND ?', `${from} 00:00`, `${to} 23:59`),
      openCases: count(`SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND status IN ('filed', 'under_mediation')`),
      underMediation: count(`SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND status = 'under_mediation'`),
      ongoingPatrols: count(`SELECT COUNT(*) AS n FROM patrol_shifts WHERE status = 'ongoing'`),
      pendingUsers: user.role === 'captain' ? count(`SELECT COUNT(*) AS n FROM users WHERE status = 'pending'`) : undefined,
      myEntriesThisMonth:
        user.role === 'tanod'
          ? count('SELECT COUNT(*) AS n FROM incidents WHERE voided_at IS NULL AND recorded_by = ? AND incident_at BETWEEN ? AND ?', user.id, `${from} 00:00`, `${to} 23:59`)
          : undefined,
    },
    trend,
    security,
    activity,
    byCategory,
    recent,
    activePatrols,
  };
}

const CSV_COLUMNS = [
  { key: 'blotter_no', header: 'Blotter No.' },
  { key: 'incident_at', header: 'Date and Time' },
  { key: 'category_label', header: 'Category' },
  { key: 'title', header: 'Title' },
  { key: 'purok_name', header: 'Purok' },
  { key: 'location_detail', header: 'Location' },
  { key: 'complainant_name', header: 'Complainant' },
  { key: 'status_label', header: 'Status' },
  { key: 'recorded_by_name', header: 'Recorded By' },
];

/** Build the monthly CSV, save a copy in exports/ (fs/promises) and return it. */
export async function exportMonthlyCsv(month) {
  const { from, to } = monthRange(month);
  const rows = listAllIncidents({ from, to });
  const csv = toCsv(rows, CSV_COLUMNS);
  const fileName = `blotter-${BARANGAY.name.toLowerCase()}-${month}.csv`;
  try {
    await fs.mkdir(EXPORT_DIR, { recursive: true });
    await fs.writeFile(path.join(EXPORT_DIR, fileName), csv, 'utf8');
  } catch (err) {
    // Saving the archive copy is optional (Render's free disk is temporary); the download still works.
    console.warn('[export] could not save archive copy:', err.message);
  }
  return { fileName, csv, count: rows.length };
}

// PDF, Word and Excel downloads live in reportExport.js.

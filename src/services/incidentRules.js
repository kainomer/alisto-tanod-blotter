// Business rules for blotter entries. Pure functions (no database), so they are
// easy to unit test and reuse in both the API and the page scripts.
import { ROLES } from './roles.js';
import { addMinutes, minutesBetween, nowPH } from '../utils/dates.js';

export const CATEGORIES = Object.freeze([
  { value: 'theft', label: 'Theft' },
  { value: 'physical_injury', label: 'Physical injury / fight' },
  { value: 'threats', label: 'Threats / oral defamation' },
  { value: 'noise', label: 'Noise disturbance' },
  { value: 'public_disturbance', label: 'Alarm and scandal' },
  { value: 'intoxication', label: 'Public intoxication' },
  { value: 'trespassing', label: 'Trespassing' },
  { value: 'vandalism', label: 'Vandalism / malicious mischief' },
  { value: 'property_dispute', label: 'Boundary / property dispute' },
  { value: 'unpaid_debt', label: 'Unpaid debt (utang)' },
  { value: 'animal', label: 'Stray or biting animal' },
  { value: 'traffic', label: 'Road / traffic incident' },
  { value: 'lost_found', label: 'Lost and found' },
  { value: 'other', label: 'Other' },
]);

export const STATUSES = Object.freeze([
  { value: 'filed', label: 'Filed', terminal: false },
  { value: 'under_mediation', label: 'Under mediation', terminal: false },
  { value: 'settled', label: 'Settled', terminal: true },
  { value: 'endorsed_police', label: 'Endorsed to police', terminal: true },
  { value: 'dismissed', label: 'Dismissed', terminal: true },
  // Certificate to File Action: the Lupon could not settle it, so the parties may go to court or the prosecutor.
  { value: 'cfa_issued', label: 'Certificate to file action issued', terminal: true },
]);

export const PARTY_ROLES = Object.freeze(['complainant', 'respondent', 'witness']);

/** Allowed status changes: from -> list of { to, roles, needsRemarks }. */
export const TRANSITIONS = Object.freeze({
  filed: [
    { to: 'under_mediation', roles: [ROLES.SECRETARY, ROLES.CAPTAIN], needsRemarks: false },
    { to: 'endorsed_police', roles: [ROLES.CAPTAIN], needsRemarks: true },
    { to: 'dismissed', roles: [ROLES.CAPTAIN], needsRemarks: true },
  ],
  under_mediation: [
    { to: 'settled', roles: [ROLES.SECRETARY, ROLES.CAPTAIN], needsRemarks: true },
    { to: 'cfa_issued', roles: [ROLES.CAPTAIN], needsRemarks: true },
    { to: 'endorsed_police', roles: [ROLES.CAPTAIN], needsRemarks: true },
    { to: 'dismissed', roles: [ROLES.CAPTAIN], needsRemarks: true },
  ],
  // A party may repudiate a settlement within 10 days (Katarungang Pambarangay); only the
  // captain records it, which reopens the case so a Certificate to File Action can follow.
  settled: [{ to: 'under_mediation', roles: [ROLES.CAPTAIN], needsRemarks: true }],
  endorsed_police: [],
  dismissed: [],
  cfa_issued: [],
});

// ---------------------------------------------------------------------------
// Katarungang Pambarangay (Local Government Code, Book III, Title One, Chapter 7)
//   Mediation by the Punong Barangay: 15 days from the first meeting.
//   Conciliation by the Pangkat ng Tagapagkasundo: 15 days, extendable once by 15 days.
//   A party may repudiate an amicable settlement within 10 days of the agreement.
// ---------------------------------------------------------------------------
export const KP_STAGES = Object.freeze({
  mediation: { label: 'Mediation by the Punong Barangay', days: 15 },
  conciliation: { label: 'Conciliation by the Pangkat', days: 15, extensionDays: 15 },
});
export const REPUDIATION_DAYS = 10;
export const HEARING_STATUSES = Object.freeze([
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'held', label: 'Held' },
  { value: 'postponed', label: 'Postponed' },
  { value: 'no_show', label: 'A party did not appear' },
  { value: 'cancelled', label: 'Cancelled' },
]);
export const HEARING_STATUS_VALUES = HEARING_STATUSES.map((h) => h.value);

/** Last day of the current Lupon stage ('YYYY-MM-DD HH:MM'), or null when not under mediation. */
export function kpDeadline({ kp_stage: stage, kp_started_at: startedAt, kp_extended: extended }) {
  const spec = KP_STAGES[stage];
  if (!spec || !startedAt) return null;
  const days = spec.days + (extended && spec.extensionDays ? spec.extensionDays : 0);
  return addMinutes(startedAt, days * 1440);
}

/** Whole days left until the deadline (negative when overdue). */
export function daysLeft(deadline, now = nowPH()) {
  if (!deadline) return null;
  return Math.ceil(minutesBetween(now, deadline) / 1440);
}

/** Lupon summary shown on the blotter entry and the dashboard. */
export function kpSummary(incident, now = nowPH()) {
  if (incident.status !== 'under_mediation' || !incident.kp_stage) return null;
  const deadline = kpDeadline(incident);
  return {
    stage: incident.kp_stage,
    stage_label: KP_STAGES[incident.kp_stage].label,
    started_at: incident.kp_started_at,
    extended: Boolean(incident.kp_extended),
    deadline,
    days_left: daysLeft(deadline, now),
    can_extend: incident.kp_stage === 'conciliation' && !incident.kp_extended,
  };
}

export const CATEGORY_VALUES = CATEGORIES.map((c) => c.value);
export const STATUS_VALUES = STATUSES.map((s) => s.value);

export const categoryLabel = (value) => CATEGORIES.find((c) => c.value === value)?.label ?? value;
export const statusLabel = (value) => STATUSES.find((s) => s.value === value)?.label ?? value;
export const isTerminal = (status) => STATUSES.find((s) => s.value === status)?.terminal ?? false;

/** Next statuses this role may move an incident to (used for the action buttons). */
export function allowedNextStatuses(fromStatus, role) {
  return (TRANSITIONS[fromStatus] ?? [])
    .filter((t) => t.roles.includes(role))
    .map((t) => ({ value: t.to, label: statusLabel(t.to), needsRemarks: t.needsRemarks }));
}

/**
 * Check a status change. Returns null when allowed, or a { status, message } problem.
 * 400 = the move itself is impossible, 403 = the move exists but not for this role.
 */
export function checkTransition(fromStatus, toStatus, role, remarks = '') {
  if (!STATUS_VALUES.includes(toStatus)) return { status: 400, message: `Unknown status "${toStatus}"` };
  if (fromStatus === toStatus) return { status: 400, message: `The case is already ${statusLabel(toStatus).toLowerCase()}` };
  const rule = (TRANSITIONS[fromStatus] ?? []).find((t) => t.to === toStatus);
  if (!rule) {
    return {
      status: 400,
      message: `A case that is ${statusLabel(fromStatus).toLowerCase()} cannot be changed to ${statusLabel(toStatus).toLowerCase()}`,
    };
  }
  if (!rule.roles.includes(role)) {
    return { status: 403, message: `Only the ${rule.roles.join(' or ')} can mark a case as ${statusLabel(toStatus).toLowerCase()}` };
  }
  if (rule.needsRemarks && (typeof remarks !== 'string' || remarks.trim().length < 5)) {
    return { status: 400, message: 'Remarks are required for this status (at least 5 characters)' };
  }
  return null;
}

/** Who may edit the details of a blotter entry. */
export function canEditIncident(incident, user) {
  if (!incident || !user) return false;
  if (incident.voided_at) return false;
  if (isTerminal(incident.status)) return false;
  if (user.role === ROLES.CAPTAIN || user.role === ROLES.SECRETARY) return true;
  return user.role === ROLES.TANOD && incident.recorded_by === user.id && incident.status === 'filed';
}

/** Only the captain may void a blotter entry (entries are never deleted). */
export const canVoidIncident = (user) => user?.role === ROLES.CAPTAIN;
export const canDeleteIncident = canVoidIncident;

/** Secretary and captain see everything; a tanod sees personal details only on entries they recorded. */
export const canSeePersonalDetails = (incident, user) =>
  Boolean(user) && (user.role !== ROLES.TANOD || incident.recorded_by === user.id);

/** The incident may not be in the future (5-minute allowance for clock drift) or before 2000. */
export function incidentTimeProblem(incidentAt, now = nowPH()) {
  if (incidentAt > addMinutes(now, 5)) return 'Incident date and time cannot be in the future';
  if (incidentAt < '2000-01-01 00:00') return 'Incident date is too far in the past';
  return null;
}

/** At least one complainant and no more than 10 parties. */
export function partiesProblem(parties) {
  if (!Array.isArray(parties) || parties.length === 0) return 'Add at least one party (the complainant)';
  if (parties.length > 10) return 'A blotter entry can list at most 10 parties';
  if (!parties.some((p) => p?.party_role === 'complainant')) return 'At least one party must be the complainant';
  return null;
}

/** Map pins must fall inside San Fabian (about 9 km from the barangay center). */
export function coordinatesProblem(lat, lng, center, maxDegrees = 0.08) {
  const hasLat = lat !== null && lat !== undefined;
  const hasLng = lng !== null && lng !== undefined;
  if (hasLat !== hasLng) return 'Map pin needs both latitude and longitude';
  if (!hasLat) return null;
  if (Math.abs(lat - center.lat) > maxDegrees || Math.abs(lng - center.lng) > maxDegrees) {
    return 'Map pin is outside the barangay area';
  }
  return null;
}

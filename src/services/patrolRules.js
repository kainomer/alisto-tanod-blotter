// Business rules for patrol shifts and log entries (pure functions).
import { ROLES } from './roles.js';
import { addMinutes, minutesBetween, nowPH } from '../utils/dates.js';

export const SHIFT_TYPES = Object.freeze({
  day: { label: 'Day shift', start: '06:00', hours: 8, window: '6:00 AM to 2:00 PM' },
  night: { label: 'Afternoon shift', start: '14:00', hours: 8, window: '2:00 PM to 10:00 PM' },
  graveyard: { label: 'Graveyard shift', start: '22:00', hours: 8, window: '10:00 PM to 6:00 AM' },
});

export const SHIFT_STATUSES = Object.freeze(['scheduled', 'ongoing', 'completed', 'cancelled']);
export const ENTRY_TYPES = Object.freeze([
  { value: 'routine', label: 'Routine check' },
  { value: 'observation', label: 'Observation' },
  { value: 'incident', label: 'Incident response' },
  { value: 'assistance', label: 'Assistance to resident' },
]);

export const MIN_PATROL_MEMBERS = 2; // buddy system: no tanod patrols alone
export const MAX_PATROL_MEMBERS = 8;
const EARLY_GRACE_MINUTES = 30;
const LATE_GRACE_MINUTES = 60;
export const START_EARLY_LIMIT_MINUTES = 120; // a patrol may start up to 2 hours before its schedule

/** Start and end time of a shift. The graveyard shift ends the next morning. */
export function shiftWindow(date, type) {
  const spec = SHIFT_TYPES[type];
  if (!spec) throw new RangeError(`Unknown shift type "${type}"`);
  const startsAt = `${date} ${spec.start}`;
  return { starts_at: startsAt, ends_at: addMinutes(startsAt, spec.hours * 60) };
}

/** True when two [start, end) windows overlap. Works on 'YYYY-MM-DD HH:MM' strings. */
export const windowsOverlap = (a, b) => a.starts_at < b.ends_at && b.starts_at < a.ends_at;

const SHIFT_TRANSITIONS = Object.freeze({
  scheduled: ['ongoing', 'cancelled'],
  ongoing: ['completed'],
  completed: [],
  cancelled: [],
});

export function nextShiftStatuses(status) {
  return SHIFT_TRANSITIONS[status] ?? [];
}

/**
 * Can this user move the shift to `to`? Members start and complete their own patrol;
 * the secretary and captain can do anything, and only they can cancel.
 * A patrol cannot be started more than 2 hours early, and needs a log entry before it is completed.
 * Returns null when allowed, or { status, message }.
 */
export function checkShiftTransition(shift, to, user, entryCount = 0, now = nowPH()) {
  if (!SHIFT_STATUSES.includes(to)) return { status: 400, message: `Unknown patrol status "${to}"` };
  if (!nextShiftStatuses(shift.status).includes(to)) {
    return { status: 400, message: `A ${shift.status} patrol cannot be changed to ${to}` };
  }
  const isOfficer = user.role === ROLES.SECRETARY || user.role === ROLES.CAPTAIN;
  const isMember = shift.memberIds?.includes(user.id) || shift.leader_id === user.id;
  if (to === 'cancelled' && !isOfficer) return { status: 403, message: 'Only the secretary or captain can cancel a patrol' };
  if (!isOfficer && !isMember) return { status: 403, message: 'Only members of this patrol can update it' };
  if (to === 'ongoing' && now < addMinutes(shift.starts_at, -START_EARLY_LIMIT_MINUTES)) {
    return { status: 400, message: `This patrol can only be started from 2 hours before ${shift.starts_at}` };
  }
  if (to === 'completed' && entryCount === 0) {
    return { status: 400, message: 'Add at least one log entry before completing the patrol' };
  }
  return null;
}

export function canLogEntry(shift, user) {
  if (shift.status !== 'ongoing') return false;
  if (user.role === ROLES.SECRETARY || user.role === ROLES.CAPTAIN) return true;
  return shift.memberIds?.includes(user.id) ?? false;
}

/** A log entry must be written during the shift (30 minutes early to 60 minutes late is allowed). */
export function entryTimeProblem(shift, loggedAt) {
  const earliest = addMinutes(shift.starts_at, -EARLY_GRACE_MINUTES);
  const latest = addMinutes(shift.ends_at, LATE_GRACE_MINUTES);
  if (loggedAt < earliest || loggedAt > latest) {
    return `Log time must be within the shift (${shift.starts_at} to ${shift.ends_at})`;
  }
  return null;
}

/** Member list checks: leader included, no duplicates, 2 to 8 people. */
export function membersProblem(memberIds, leaderId) {
  if (!Array.isArray(memberIds)) return 'Members must be a list';
  const unique = new Set(memberIds);
  if (unique.size !== memberIds.length) return 'A tanod is listed twice';
  if (!unique.has(leaderId)) return 'The team leader must be one of the members';
  if (unique.size < MIN_PATROL_MEMBERS) return `A patrol needs at least ${MIN_PATROL_MEMBERS} tanods (buddy system)`;
  if (unique.size > MAX_PATROL_MEMBERS) return `A patrol can have at most ${MAX_PATROL_MEMBERS} tanods`;
  return null;
}

/** Hours actually patrolled: uses real start/end times when recorded, otherwise the schedule. */
export function patrolHours(shifts) {
  const minutes = shifts
    .filter((s) => s.status === 'completed')
    .reduce((sum, s) => {
      const start = s.started_at ?? s.starts_at;
      const end = s.ended_at ?? s.ends_at;
      return sum + Math.max(0, minutesBetween(start, end));
    }, 0);
  return Math.round((minutes / 60) * 10) / 10;
}

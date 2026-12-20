// Request body and query schemas for every endpoint (see utils/validate.js).
import { BARANGAY } from '../config.js';
import { CATEGORY_VALUES, HEARING_STATUS_VALUES, PARTY_ROLES, STATUS_VALUES, coordinatesProblem, incidentTimeProblem, partiesProblem } from '../services/incidentRules.js';
import { ENTRY_TYPES, SHIFT_STATUSES, SHIFT_TYPES } from '../services/patrolRules.js';
import { ROLE_VALUES, USER_STATUSES } from '../services/roles.js';
import { ID_STATUS_VALUES, ID_TYPE_VALUES } from '../services/residentService.js';
import { todayPH } from '../utils/dates.js';
import { passwordProblem } from '../utils/password.js';
import { assertValid } from '../utils/validate.js';
import { ValidationError } from '../utils/errors.js';

const NAME_RE = /^[\p{L} .,'-]+$/u;
const USERNAME_RE = /^[a-z0-9._]+$/i;

export const loginSchema = {
  username: { type: 'string', required: true, label: 'Username', max: 40 },
  password: { type: 'string', required: true, label: 'Password', max: 72, trim: false },
};

const personFields = {
  full_name: { type: 'string', required: true, label: 'Full name', min: 3, max: 80, pattern: NAME_RE, patternMessage: 'Full name can only contain letters, spaces, periods and hyphens' },
  username: { type: 'string', required: true, label: 'Username', min: 4, max: 30, pattern: USERNAME_RE, patternMessage: 'Username can only use letters, numbers, dots and underscores' },
  email: { type: 'email', label: 'Email' },
  phone: { type: 'phone', label: 'Mobile number' },
  purok_id: { type: 'int', label: 'Purok', min: 1 },
};

const passwordRule = (required) => ({
  type: 'string',
  required,
  label: 'Password',
  trim: false,
  custom: (value) => passwordProblem(value),
});

export const changePasswordSchema = {
  current_password: { type: 'string', required: true, label: 'Current password', max: 72, trim: false },
  password: { ...passwordRule(true), label: 'New password' },
  confirm_password: {
    type: 'string',
    required: true,
    label: 'Confirm new password',
    trim: false,
    custom: (value, input) => (value !== input.password ? 'Passwords do not match' : null),
  },
};

export const registerSchema = {
  ...personFields,
  password: passwordRule(true),
  confirm_password: {
    type: 'string',
    required: true,
    label: 'Confirm password',
    trim: false,
    custom: (value, input) => (value !== input.password ? 'Passwords do not match' : null),
  },
};

export const createUserSchema = {
  ...personFields,
  role: { type: 'enum', required: true, values: ROLE_VALUES, label: 'Role' },
  badge_no: { type: 'string', label: 'Badge number', max: 20, pattern: /^[A-Z0-9-]+$/, patternMessage: 'Badge number uses capital letters, numbers and hyphens' },
  password: passwordRule(true),
};

export const updateUserSchema = { ...createUserSchema, password: passwordRule(false) };

export const userStatusSchema = { status: { type: 'enum', required: true, values: USER_STATUSES, label: 'Status' } };

export const userQuerySchema = {
  role: { type: 'enum', values: ROLE_VALUES, label: 'Role' },
  status: { type: 'enum', values: USER_STATUSES, label: 'Status' },
  q: { type: 'string', max: 60, label: 'Search' },
  page: { type: 'int', min: 1, default: 1, label: 'Page' },
  limit: { type: 'int', min: 1, max: 100, default: 25, label: 'Limit' },
};

export const partySchema = {
  party_role: { type: 'enum', required: true, values: PARTY_ROLES, label: 'Party role' },
  full_name: { type: 'string', required: true, min: 2, max: 80, pattern: NAME_RE, label: 'Party name', patternMessage: 'Party name can only contain letters, spaces, periods and hyphens' },
  age: { type: 'int', min: 1, max: 120, label: 'Age' },
  sex: { type: 'enum', values: ['M', 'F'], label: 'Sex' },
  address: { type: 'string', max: 160, label: 'Address' },
  contact_no: { type: 'phone', label: 'Contact number' },
  resident_id: { type: 'int', min: 1, label: 'Resident record' },
};

// ---- Residents (complainant identity records) ----
export const residentSchema = {
  full_name: { type: 'string', required: true, label: 'Full name', min: 3, max: 80, pattern: NAME_RE, patternMessage: 'Full name can only contain letters, spaces, periods and hyphens' },
  birthdate: {
    type: 'date',
    label: 'Birthdate',
    custom: (v) => (v > todayPH() ? 'Birthdate cannot be in the future' : v < '1900-01-01' ? 'Birthdate is too far in the past' : null),
  },
  sex: { type: 'enum', values: ['M', 'F'], label: 'Sex' },
  contact_no: { type: 'phone', label: 'Mobile number' },
  email: { type: 'email', label: 'Email' },
  notify_ok: { type: 'boolean', default: false, label: 'Agreed to receive case updates' },
  address: { type: 'string', max: 160, label: 'Address' },
  purok_id: { type: 'int', min: 1, label: 'Purok' },
  is_resident: { type: 'boolean', default: true, label: 'Lives in Bolasi' },
  id_type: { type: 'enum', values: ID_TYPE_VALUES, label: 'ID type' },
  id_number: {
    type: 'string',
    min: 4,
    max: 40,
    label: 'ID number',
    pattern: /^[A-Za-z0-9][A-Za-z0-9 -]*$/,
    patternMessage: 'ID number can only use letters, numbers, spaces and hyphens',
    custom: (v, input) => (!input.id_type ? 'Choose the ID type for this number' : null),
  },
};

/** Resident body plus the rule that a Bolasi resident needs a purok. */
export function parseResident(body) {
  const data = assertValid(residentSchema, body);
  if (data.is_resident && !data.purok_id) {
    throw new ValidationError('Choose the purok where the person lives', [{ field: 'purok_id', message: 'Choose the purok' }]);
  }
  if (!data.is_resident) data.purok_id = null;
  return data;
}

export const residentQuerySchema = {
  q: { type: 'string', max: 80, label: 'Search' },
  id_status: { type: 'enum', values: ID_STATUS_VALUES, label: 'ID status' },
  purok_id: { type: 'int', min: 1, label: 'Purok' },
  page: { type: 'int', min: 1, default: 1, label: 'Page' },
  limit: { type: 'int', min: 1, max: 100, default: 20, label: 'Limit' },
};

export const partyEmailSchema = {
  email: { type: 'email', required: true, label: 'Email' },
  notify_ok: { type: 'boolean', default: false, label: 'Agreed to receive case updates' },
};

export const emailQuerySchema = {
  q: { type: 'string', max: 80, label: 'Search' },
  status: { type: 'enum', values: ['sent', 'failed', 'skipped', 'opened', 'queued'], label: 'Status' },
  role: { type: 'enum', values: ['complainant', 'respondent'], label: 'Role' },
  page: { type: 'int', min: 1, default: 1, label: 'Page' },
  limit: { type: 'int', min: 1, max: 100, default: 20, label: 'Limit' },
};

export const idDecisionSchema = {
  decision: { type: 'enum', required: true, values: ['verified', 'rejected'], label: 'Decision' },
  note: { type: 'string', max: 300, label: 'Note' },
};

export const manualNoticeSchema = {
  channel: { type: 'enum', required: true, values: ['email', 'email_manual'], label: 'Channel' },
  resident_id: { type: 'int', required: true, min: 1, label: 'Complainant' },
  template: { type: 'string', max: 40, label: 'Message' },
  subject: { type: 'string', max: 200, label: 'Subject' },
  body: { type: 'string', min: 10, max: 2000, label: 'Message' },
};

export const incidentSchema = {
  category: { type: 'enum', required: true, values: CATEGORY_VALUES, label: 'Category' },
  title: { type: 'string', required: true, min: 5, max: 120, label: 'Title' },
  narrative: { type: 'string', required: true, min: 20, max: 4000, label: 'Narrative' },
  incident_at: { type: 'datetime', required: true, label: 'Incident date and time', custom: (v) => incidentTimeProblem(v) },
  purok_id: { type: 'int', required: true, min: 1, label: 'Purok' },
  location_detail: { type: 'string', max: 160, label: 'Location details' },
  lat: { type: 'number', min: -90, max: 90, label: 'Latitude' },
  lng: { type: 'number', min: -180, max: 180, label: 'Longitude' },
  action_taken: { type: 'string', max: 1000, label: 'Action taken' },
  patrol_shift_id: { type: 'int', min: 1, label: 'Patrol shift' },
  parties: { type: 'array', required: true, minItems: 1, maxItems: 10, label: 'Parties' },
};

/** Incident body: top-level fields, every party, and cross-field rules. */
export function parseIncident(body) {
  const data = assertValid(incidentSchema, body);
  const coordProblem = coordinatesProblem(data.lat, data.lng, BARANGAY.center);
  if (coordProblem) throw new ValidationError(coordProblem, [{ field: 'lat', message: coordProblem }]);
  data.parties = data.parties.map((party, index) => {
    try {
      return assertValid(partySchema, party);
    } catch (err) {
      const details = err.details?.map((d) => ({ field: `parties[${index}].${d.field}`, message: `Party ${index + 1}: ${d.message}` }));
      throw new ValidationError(details?.[0]?.message ?? err.message, details);
    }
  });
  const problem = partiesProblem(data.parties);
  if (problem) throw new ValidationError(problem, [{ field: 'parties', message: problem }]);
  return data;
}

export const incidentStatusSchema = {
  status: { type: 'enum', required: true, values: STATUS_VALUES, label: 'Status' },
  remarks: { type: 'string', max: 1000, label: 'Remarks' },
};

export const incidentQuerySchema = {
  from: { type: 'date', label: 'From date' },
  to: { type: 'date', label: 'To date', custom: (to, q) => (q.from && to < q.from ? 'To date must be on or after the from date' : null) },
  purok_id: { type: 'int', min: 1, label: 'Purok' },
  category: { type: 'enum', values: CATEGORY_VALUES, label: 'Category' },
  status: { type: 'enum', values: [...STATUS_VALUES, 'open'], label: 'Status' },
  q: { type: 'string', max: 80, label: 'Search' },
  mine: { type: 'boolean', default: false, label: 'Mine' },
  voided: { type: 'enum', values: ['true', 'false'], label: 'Voided' },
  page: { type: 'int', min: 1, default: 1, label: 'Page' },
  limit: { type: 'int', min: 1, max: 100, default: 20, label: 'Limit' },
};

export const voidSchema = {
  reason: { type: 'string', required: true, min: 10, max: 500, label: 'Reason for voiding' },
};

export const kpNoteSchema = {
  remarks: { type: 'string', max: 500, label: 'Remarks' },
};

export const hearingSchema = {
  scheduled_at: { type: 'datetime', required: true, label: 'Hearing date and time' },
  venue: { type: 'string', max: 120, label: 'Venue' },
  notes: { type: 'string', max: 1000, label: 'Notes' },
};

export const hearingUpdateSchema = {
  status: { type: 'enum', values: HEARING_STATUS_VALUES, label: 'Hearing status' },
  notes: { type: 'string', max: 1000, label: 'Notes' },
  summons_served_at: { type: 'datetime', label: 'Summons served on' },
};

export const peopleQuerySchema = {
  q: { type: 'string', required: true, min: 3, max: 80, label: 'Name' },
};

export const certifiedCopyQuerySchema = {
  purpose: { type: 'string', max: 120, label: 'Purpose' },
  requested_by: { type: 'string', max: 80, label: 'Requested by' },
};

export const shiftSchema = {
  shift_date: { type: 'date', required: true, label: 'Shift date' },
  shift_type: { type: 'enum', required: true, values: Object.keys(SHIFT_TYPES), label: 'Shift' },
  leader_id: { type: 'int', required: true, min: 1, label: 'Team leader' },
  member_ids: { type: 'array', required: true, minItems: 2, maxItems: 8, label: 'Patrol members' },
  route: { type: 'array', default: [], maxItems: 20, label: 'Route' },
  remarks: { type: 'string', max: 500, label: 'Remarks' },
};

export function parseShift(body) {
  const data = assertValid(shiftSchema, body);
  const toIds = (list, label) =>
    list.map((v) => {
      const n = Number(v);
      if (!Number.isInteger(n) || n < 1) throw new ValidationError(`${label} has an invalid id`);
      return n;
    });
  data.member_ids = toIds(data.member_ids, 'Patrol members');
  data.route = toIds(data.route ?? [], 'Route');
  return data;
}

export const shiftStatusSchema = {
  status: { type: 'enum', required: true, values: SHIFT_STATUSES, label: 'Status' },
  remarks: { type: 'string', max: 500, label: 'Remarks' },
};

export const shiftQuerySchema = {
  from: { type: 'date', label: 'From date' },
  to: { type: 'date', label: 'To date' },
  status: { type: 'enum', values: SHIFT_STATUSES, label: 'Status' },
  mine: { type: 'boolean', default: false, label: 'Mine' },
  page: { type: 'int', min: 1, default: 1, label: 'Page' },
  limit: { type: 'int', min: 1, max: 100, default: 20, label: 'Limit' },
};

export const entrySchema = {
  logged_at: { type: 'datetime', label: 'Log time' },
  purok_id: { type: 'int', required: true, min: 1, label: 'Purok' },
  entry_type: { type: 'enum', required: true, values: ENTRY_TYPES.map((t) => t.value), label: 'Entry type' },
  observation: { type: 'string', required: true, min: 5, max: 1000, label: 'Observation' },
  incident_id: { type: 'int', min: 1, label: 'Linked blotter entry' },
};

export const monthQuerySchema = { month: { type: 'month', required: true, label: 'Month' } };

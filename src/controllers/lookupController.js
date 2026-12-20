// Lookups: puroks, dropdown values, PSGC, map search, audit trail, health.
import { BARANGAY } from '../config.js';
import { getDb } from '../db/index.js';
import { CATEGORIES, PARTY_ROLES, STATUSES } from '../services/incidentRules.js';
import { ENTRY_TYPES, SHIFT_STATUSES, SHIFT_TYPES } from '../services/patrolRules.js';
import { ROLE_LABELS } from '../services/roles.js';
import { getBarangays, getMunicipalities } from '../services/psgcService.js';
import { reverseGeocode, searchPlace } from '../services/geocodeService.js';
import { listAudit } from '../services/auditService.js';
import { ValidationError } from '../utils/errors.js';

export function puroks(_req, res) {
  const data = getDb()
    .prepare(
      `SELECT p.*, (SELECT COUNT(*) FROM incidents i WHERE i.purok_id = p.id AND i.voided_at IS NULL) AS incident_count
       FROM puroks p ORDER BY p.id`,
    )
    .all();
  res.json({ data });
}

export function meta(_req, res) {
  res.json({
    barangay: BARANGAY,
    categories: CATEGORIES,
    statuses: STATUSES,
    partyRoles: PARTY_ROLES,
    shiftTypes: Object.entries(SHIFT_TYPES).map(([value, spec]) => ({ value, ...spec })),
    shiftStatuses: SHIFT_STATUSES,
    entryTypes: ENTRY_TYPES,
    roles: Object.entries(ROLE_LABELS).map(([value, label]) => ({ value, label })),
  });
}

export async function municipalities(req, res) {
  res.json(await getMunicipalities(req.query.province || undefined));
}

export async function barangays(req, res) {
  res.json(await getBarangays(req.query.municipality || undefined));
}

export async function geoSearch(req, res) {
  res.json(await searchPlace(req.query.q));
}

export async function geoReverse(req, res) {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw new ValidationError('lat and lng must be numbers');
  res.json(await reverseGeocode(lat, lng));
}

export function audit(req, res) {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const entity = ['incident', 'patrol', 'user', 'resident', 'report', 'database'].includes(req.query.entity) ? req.query.entity : undefined;
  res.json(listAudit({ page, limit: 50, entity }));
}

export function health(_req, res) {
  const users = getDb().prepare('SELECT COUNT(*) AS n FROM users').get().n;
  res.json({ status: 'ok', uptimeSeconds: Math.round(process.uptime()), users, time: new Date().toISOString() });
}

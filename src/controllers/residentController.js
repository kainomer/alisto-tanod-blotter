// Request handlers for /api/residents (complainant identity records)
import {
  createResident, decideId, getResident, ID_STATUSES, ID_TYPES, listResidents, openIdPhoto, saveIdPhoto, updateResident,
} from '../services/residentService.js';
import { parseResident } from '../validators/schemas.js';
import { parseId } from '../utils/validate.js';

export function list(req, res) {
  res.json(listResidents(req.validQuery, req.user));
}

export function options(_req, res) {
  res.json({ id_types: ID_TYPES, id_statuses: ID_STATUSES });
}

export function show(req, res) {
  res.json(getResident(parseId(req.params.id), req.user));
}

export function create(req, res) {
  const resident = createResident(parseResident(req.body), req.user);
  res.status(201).location(`/api/residents/${resident.id}`).json({ resident });
}

export function update(req, res) {
  res.json({ resident: updateResident(parseId(req.params.id), parseResident(req.body), req.user) });
}

export function uploadId(req, res) {
  res.json({ resident: saveIdPhoto(parseId(req.params.id), req.body, req.user) });
}

export function idPhoto(req, res) {
  const { file, mime } = openIdPhoto(parseId(req.params.id), req.user);
  res.type(mime);
  res.set('Content-Disposition', 'inline');
  res.set('Cache-Control', 'private, no-store');
  res.sendFile(file);
}

export function decide(req, res) {
  res.json({ resident: decideId(parseId(req.params.id), req.valid, req.user) });
}

// Request handlers for /api/patrols
import {
  addEntry,
  changeShiftStatus,
  createShift,
  deleteEntry,
  deleteShift,
  getShift,
  listShifts,
  updateShift,
} from '../services/patrolService.js';
import { parseShift } from '../validators/schemas.js';
import { parseId } from '../utils/validate.js';

export function list(req, res) {
  res.json(listShifts(req.validQuery, req.user));
}

export function show(req, res) {
  res.json({ patrol: getShift(parseId(req.params.id), req.user) });
}

export function create(req, res) {
  const patrol = createShift(parseShift(req.body), req.user);
  res.status(201).location(`/api/patrols/${patrol.id}`).json({ patrol });
}

export function update(req, res) {
  res.json({ patrol: updateShift(parseId(req.params.id), parseShift(req.body), req.user) });
}

export function changeStatus(req, res) {
  res.json({ patrol: changeShiftStatus(parseId(req.params.id), req.valid, req.user) });
}

export function remove(req, res) {
  deleteShift(parseId(req.params.id), req.user);
  res.status(204).end();
}

export function createEntry(req, res) {
  const entry = addEntry(parseId(req.params.id), req.valid, req.user);
  res.status(201).json({ entry });
}

export function removeEntry(req, res) {
  deleteEntry(parseId(req.params.id), parseId(req.params.entryId, 'entry id'), req.user);
  res.status(204).end();
}

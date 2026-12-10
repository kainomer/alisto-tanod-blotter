// Request handlers for /api/users (captain only)
import { createUser, deleteUser, getUserById, listActiveTanods, listUsers, setUserStatus, updateUser } from '../services/userService.js';
import { parseId } from '../utils/validate.js';

export function list(req, res) {
  res.json(listUsers(req.validQuery));
}

export function tanods(_req, res) {
  res.json({ data: listActiveTanods() });
}

export function show(req, res) {
  res.json({ user: getUserById(parseId(req.params.id)) });
}

export async function create(req, res) {
  const user = await createUser(req.valid, req.user);
  res.status(201).location(`/api/users/${user.id}`).json({ user });
}

export async function update(req, res) {
  const user = await updateUser(parseId(req.params.id), req.valid, req.user);
  res.json({ user });
}

export function changeStatus(req, res) {
  const user = setUserStatus(parseId(req.params.id), req.valid.status, req.user);
  res.json({ user });
}

export function remove(req, res) {
  deleteUser(parseId(req.params.id), req.user);
  res.status(204).end();
}

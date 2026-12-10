// Request handlers for /api/backups (barangay captain only)
import { audit } from '../services/auditService.js';
import { backupPath, createBackup, listBackups } from '../services/backupService.js';

export function list(_req, res) {
  res.json({ data: listBackups() });
}

export function create(req, res) {
  res.status(201).json({ backup: createBackup({ actor: req.user, reason: 'manual' }) });
}

export function download(req, res) {
  const file = backupPath(req.params.name);
  audit({ userId: req.user.id, action: 'download', entity: 'database', details: { name: req.params.name } });
  res.download(file, req.params.name);
}

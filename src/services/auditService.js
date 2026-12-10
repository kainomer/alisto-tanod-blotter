// Audit trail built on the Node.js EventEmitter (events module).
// Services call audit(...) which emits an 'audit' event. Listeners save it to the
// audit_logs table and append it to logs/audit.log with fs.appendFile, a Node.js
// callback API, so the file write never blocks the request.
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { getDb } from '../db/index.js';
import { config, ROOT } from '../config.js';
import { nowPH } from '../utils/dates.js';

export const auditBus = new EventEmitter();
const AUDIT_FILE = path.join(ROOT, 'logs', 'audit.log');

// Listener 1: save to the database.
auditBus.on('audit', (event) => {
  getDb()
    .prepare(
      `INSERT INTO audit_logs (user_id, action, entity, entity_id, details, created_at)
       VALUES (@userId, @action, @entity, @entityId, @details, @at)`,
    )
    .run({ ...event, details: event.details ? JSON.stringify(event.details) : null });
});

// Listener 2: append to a log file using the callback style.
auditBus.on('audit', (event) => {
  if (!config.logToFile) return;
  const line = `${event.at} user=${event.userId ?? '-'} ${event.action} ${event.entity}#${event.entityId ?? '-'}\n`;
  fs.appendFile(AUDIT_FILE, line, (err) => {
    if (err) console.error('[audit] could not write audit.log:', err.message);
  });
});

/** Record that a user did something. */
export function audit({ userId = null, action, entity, entityId = null, details = null }) {
  auditBus.emit('audit', { userId, action, entity, entityId, details, at: nowPH() });
}

export function listAudit({ page = 1, limit = 50, entity } = {}) {
  const db = getDb();
  const where = entity ? 'WHERE a.entity = ?' : '';
  const params = entity ? [entity] : [];
  const total = db.prepare(`SELECT COUNT(*) AS n FROM audit_logs a ${where}`).get(...params).n;
  const rows = db
    .prepare(
      `SELECT a.*, u.full_name AS user_name, u.role AS user_role
       FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id
       ${where} ORDER BY a.created_at DESC, a.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...params, limit, (page - 1) * limit)
    .map((r) => ({ ...r, details: r.details ? JSON.parse(r.details) : null }));
  return { data: rows, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
}

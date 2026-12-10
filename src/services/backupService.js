// Database backups. SQLite's VACUUM INTO writes a clean, consistent copy of the whole
// database to a new file while the app keeps running. A copy is made once a day by the
// server (and on demand by the captain); only the newest BACKUP_KEEP files are kept.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { getDb } from '../db/index.js';
import { audit } from './auditService.js';
import { NotFoundError } from '../utils/errors.js';
import { nowPH } from '../utils/dates.js';

const NAME_RE = /^tanod-\d{4}-\d{2}-\d{2}-\d{4}(-\d+)?\.db$/;

export function listBackups() {
  if (!fs.existsSync(config.backupDir)) return [];
  return fs
    .readdirSync(config.backupDir)
    .filter((f) => NAME_RE.test(f))
    .map((name) => {
      const stat = fs.statSync(path.join(config.backupDir, name));
      return { name, size: stat.size, created_at: nowPH(stat.mtime) };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

/** Make a backup now. Returns { name, size }. */
export function createBackup({ actor = null, reason = 'manual' } = {}) {
  fs.mkdirSync(config.backupDir, { recursive: true });
  const stamp = nowPH().replace(' ', '-').replace(':', '');
  let name = `tanod-${stamp}.db`;
  for (let n = 2; fs.existsSync(path.join(config.backupDir, name)); n += 1) name = `tanod-${stamp}-${n}.db`;
  const target = path.join(config.backupDir, name);
  // VACUUM INTO takes a file path as a SQL string literal; the name is built above, never from input.
  getDb().exec(`VACUUM INTO '${target.replaceAll("'", "''")}'`);
  prune();
  audit({ userId: actor?.id ?? null, action: 'backup', entity: 'database', details: { name, reason } });
  return { name, size: fs.statSync(target).size };
}

function prune() {
  for (const old of listBackups().slice(config.backupKeep)) fs.rmSync(path.join(config.backupDir, old.name), { force: true });
}

/** Full path of a backup, for download. Only names made by createBackup are accepted. */
export function backupPath(name) {
  if (!NAME_RE.test(name)) throw new NotFoundError('Backup');
  const file = path.join(config.backupDir, name);
  if (!fs.existsSync(file)) throw new NotFoundError('Backup');
  return file;
}

/** Back up once a day (and once at startup when today's copy is missing). */
export function scheduleDailyBackups() {
  const run = () => {
    const today = nowPH().slice(0, 10);
    if (listBackups().some((b) => b.name.startsWith(`tanod-${today}`))) return;
    try {
      const { name } = createBackup({ reason: 'daily' });
      console.log(`[backup] Saved ${name}`);
    } catch (err) {
      console.error('[backup] Failed:', err.message);
    }
  };
  run();
  const timer = setInterval(run, 60 * 60 * 1000); // check every hour
  timer.unref();
  return timer;
}

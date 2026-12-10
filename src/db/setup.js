// Prepare a REAL (non-sample) database: the 7 puroks and the first captain account.
// Use this instead of `npm run seed` when the barangay starts using the system.
//
//   npm run setup -- --username kapitan --name "Juan Dela Cruz" --password "S3cure-pass!"
//
// or set INITIAL_CAPTAIN_USERNAME, INITIAL_CAPTAIN_NAME and INITIAL_CAPTAIN_PASSWORD and the
// server does it by itself on first start when the database is empty and AUTO_SEED=false.
// Every other account is then created by the captain from the Users page.
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { closeDb, getDb, isEmpty } from './index.js';
import { PUROKS } from './seedData.js';
import { hashPassword, passwordProblem } from '../utils/password.js';
import { nowPH } from '../utils/dates.js';

export async function setupRealDatabase({ username, name, password, log = console.log }) {
  if (!username || !name || !password) throw new Error('Username, full name and password are required');
  const problem = passwordProblem(password);
  if (problem) throw new Error(`Password: ${problem}`);
  const db = getDb();
  if (!isEmpty()) throw new Error('The database already has users. Setup only runs on an empty database.');
  const hash = await hashPassword(password);
  const now = nowPH();
  db.transaction(() => {
    if (db.prepare('SELECT COUNT(*) AS n FROM puroks').get().n === 0) {
      const insertPurok = db.prepare('INSERT INTO puroks (code, name, landmark, lat, lng) VALUES (?, ?, ?, ?, ?)');
      for (const p of PUROKS) insertPurok.run(p.code, p.name, p.landmark, p.points[0][0], p.points[0][1]);
    }
    db.prepare(
      `INSERT INTO users (full_name, username, role, status, password_hash, created_at, updated_at)
       VALUES (?, ?, 'captain', 'active', ?, ?, ?)`,
    ).run(name, username, hash, now, now);
  })();
  log(`[setup] Puroks loaded and captain account "${username}" created. Log in and add the other users.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { values } = parseArgs({ options: { username: { type: 'string' }, name: { type: 'string' }, password: { type: 'string' } } });
  setupRealDatabase(values)
    .catch((err) => {
      console.error('[setup] Failed:', err.message);
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}

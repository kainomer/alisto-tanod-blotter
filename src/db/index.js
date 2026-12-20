// Database access with Node's built-in SQLite module (node:sqlite, Node 22.13+).
// Built in means no native package to compile, so `npm start` works the same on
// Windows, macOS, Linux and Render.
//
// The queries are synchronous. Each one is a small indexed lookup on a local
// file that finishes in well under a millisecond. The slow work in this system
// (HTTP calls to PSGC and Nominatim, writing log and export files, password
// hashing) is all asynchronous, so it never blocks the event loop.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT } from '../config.js';

let db = null;

const NAMED_PARAM_RE = /@([A-Za-z_][A-Za-z0-9_]*)/g;

/** Keep only the @named values the SQL uses; undefined becomes NULL, booleans 1/0. */
function bindable(sql, params) {
  const names = new Set([...sql.matchAll(NAMED_PARAM_RE)].map((m) => m[1]));
  const out = {};
  for (const name of names) {
    const value = params[name];
    out[name] = value === undefined ? null : typeof value === 'boolean' ? Number(value) : value;
  }
  return out;
}

const isNamedObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value) && !Buffer.isBuffer(value);

/** Small wrapper so statements accept one object with extra keys (like other SQLite libraries). */
class Statement {
  constructor(raw, sql) {
    this.raw = raw;
    this.sql = sql;
  }

  #args(params) {
    if (params.length === 1 && isNamedObject(params[0])) return [bindable(this.sql, params[0])];
    return params.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
  }

  get(...params) {
    return this.raw.get(...this.#args(params));
  }

  all(...params) {
    return this.raw.all(...this.#args(params));
  }

  run(...params) {
    const info = this.raw.run(...this.#args(params));
    return { changes: Number(info.changes), lastInsertRowid: Number(info.lastInsertRowid) };
  }
}

class Database {
  constructor(file) {
    this.raw = new DatabaseSync(file);
    this.depth = 0;
  }

  prepare(sql) {
    return new Statement(this.raw.prepare(sql), sql);
  }

  exec(sql) {
    this.raw.exec(sql);
  }

  /** Returns a function that runs `fn` inside BEGIN/COMMIT, or ROLLBACK if it throws. */
  transaction(fn) {
    return (...args) => {
      if (this.depth > 0) return fn(...args); // already inside a transaction
      this.raw.exec('BEGIN');
      this.depth += 1;
      try {
        const result = fn(...args);
        this.raw.exec('COMMIT');
        return result;
      } catch (err) {
        this.raw.exec('ROLLBACK');
        throw err;
      } finally {
        this.depth -= 1;
      }
    };
  }

  close() {
    this.raw.close();
  }
}

/**
 * Bring an older database up to date: the incidents table gained the Lupon, CFA and void
 * columns and the 'cfa_issued' status. SQLite cannot change a CHECK rule in place, so the
 * table is rebuilt once (the documented copy, drop, rename steps), keeping every row and id.
 */
function migrateIncidents(database) {
  const row = database.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'incidents'").get();
  if (!row || row.sql.includes('cfa_issued')) return;
  const oldCols = database.prepare('PRAGMA table_info(incidents)').all().map((c) => c.name);
  const createSql = fs
    .readFileSync(path.join(ROOT, 'src', 'db', 'schema.sql'), 'utf8')
    .match(/CREATE TABLE IF NOT EXISTS incidents \(([\s\S]*?)\n\);/)[0]
    .replace('CREATE TABLE IF NOT EXISTS incidents', 'CREATE TABLE incidents_new');
  database.exec('PRAGMA foreign_keys = OFF');
  database.exec('BEGIN');
  try {
    database.exec(createSql);
    const cols = oldCols.join(', ');
    database.exec(`INSERT INTO incidents_new (${cols}) SELECT ${cols} FROM incidents`);
    database.exec('DROP TABLE incidents');
    database.exec('ALTER TABLE incidents_new RENAME TO incidents');
    database.exec('COMMIT');
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  } finally {
    database.exec('PRAGMA foreign_keys = ON');
  }
  console.log('[db] Upgraded the incidents table (Lupon, certificate and void columns).');
}

/** Older databases: incident_parties gains resident_id (the link to the residents table). */
function migrateParties(database) {
  const exists = database.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'incident_parties'").get();
  if (!exists) return;
  const cols = database.prepare('PRAGMA table_info(incident_parties)').all().map((c) => c.name);
  if (!cols.includes('resident_id')) database.exec('ALTER TABLE incident_parties ADD COLUMN resident_id INTEGER REFERENCES residents(id)');
}

/** Residents created before the email column existed. */
function migrateResidents(database) {
  const cols = database.prepare('PRAGMA table_info(residents)').all().map((c) => c.name);
  if (cols.length && !cols.includes('email')) database.exec('ALTER TABLE residents ADD COLUMN email TEXT');
  if (cols.length && !cols.includes('notify_ok')) database.exec('ALTER TABLE residents ADD COLUMN notify_ok INTEGER NOT NULL DEFAULT 0');
  if (cols.length && !cols.includes('consent_at')) database.exec('ALTER TABLE residents ADD COLUMN consent_at TEXT');
  if (cols.length && !cols.includes('consent_by')) database.exec('ALTER TABLE residents ADD COLUMN consent_by INTEGER REFERENCES users(id)');
  const hearingCols = database.prepare('PRAGMA table_info(hearings)').all().map((c) => c.name);
  if (hearingCols.length && !hearingCols.includes('reminder_sent_at')) database.exec('ALTER TABLE hearings ADD COLUMN reminder_sent_at TEXT');
  const noticeCols = database.prepare('PRAGMA table_info(notifications)').all().map((c) => c.name);
  if (noticeCols.length && !noticeCols.includes('party_role')) {
    database.exec('ALTER TABLE notifications ADD COLUMN party_role TEXT');
    // Before respondents could get emails, every update went to a complainant.
    database.exec("UPDATE notifications SET party_role = 'complainant' WHERE resident_id IS NOT NULL");
  }
}

/**
 * Complainants recorded before the residents table existed get a resident record each
 * (same name and address = same person), with an unverified ID, so they can be tracked.
 */
function linkOldComplainants(database) {
  const rows = database
    .prepare(
      `SELECT x.id, x.full_name, x.sex, x.address, x.contact_no, i.recorded_by, i.created_at
       FROM incident_parties x JOIN incidents i ON i.id = x.incident_id
       WHERE x.party_role = 'complainant' AND x.resident_id IS NULL ORDER BY x.id`,
    )
    .all();
  if (!rows.length) return;
  const insert = database.prepare(
    `INSERT INTO residents (full_name, sex, contact_no, address, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  const link = database.prepare('UPDATE incident_parties SET resident_id = ? WHERE id = ?');
  const seen = new Map();
  database.transaction(() => {
    for (const r of rows) {
      const key = `${r.full_name.trim().replace(/\s+/g, ' ').toLowerCase()}|${(r.address ?? '').trim().toLowerCase()}`;
      if (!seen.has(key)) seen.set(key, insert.run(r.full_name.trim(), r.sex, r.contact_no, r.address, r.recorded_by, r.created_at, r.created_at).lastInsertRowid);
      link.run(seen.get(key), r.id);
    }
  })();
  console.log(`[db] Linked ${rows.length} older complainant(s) to ${seen.size} resident record(s).`);
}

/** Records made from a blotter entry before the purok was read from the address ("Purok 3, …"). */
function fillMissingPuroks(database) {
  const rows = database.prepare("SELECT id, address FROM residents WHERE purok_id IS NULL AND is_resident = 1 AND address LIKE '%purok%'").all();
  if (!rows.length) return;
  const find = database.prepare('SELECT id FROM puroks WHERE name = ? OR name LIKE ? ORDER BY id LIMIT 1');
  const set = database.prepare('UPDATE residents SET purok_id = ? WHERE id = ?');
  for (const r of rows) {
    const n = /purok\s*(\d+)/i.exec(r.address)?.[1];
    const purok = n ? find.get(`Purok ${Number(n)}`, `Purok ${Number(n)} %`)?.id : null;
    if (purok) set.run(purok, r.id);
  }
}

export function getDb() {
  if (db) return db;
  const file = config.dbPath;
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  db = new Database(file);
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  // Synchronous on purpose: runs once at startup, before the server accepts requests.
  const schema = fs.readFileSync(path.join(ROOT, 'src', 'db', 'schema.sql'), 'utf8');
  migrateIncidents(db);
  migrateParties(db);
  migrateResidents(db);
  db.exec(schema);
  linkOldComplainants(db);
  fillMissingPuroks(db);
  // Cases already under mediation before the Lupon tracking existed: start their clock
  // from the day they entered mediation.
  db.exec(`UPDATE incidents SET kp_stage = 'mediation', kp_started_at = COALESCE(
      (SELECT MAX(changed_at) FROM incident_status_history h WHERE h.incident_id = incidents.id AND h.to_status = 'under_mediation'), updated_at)
    WHERE status = 'under_mediation' AND kp_stage IS NULL`);
  return db;
}

/** Wrap a function in a SQLite transaction (all-or-nothing). */
export function transaction(fn) {
  return getDb().transaction(fn);
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
  }
}

export function isEmpty() {
  const row = getDb().prepare('SELECT COUNT(*) AS n FROM users').get();
  return row.n === 0;
}

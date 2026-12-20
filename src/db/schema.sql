-- Barangay Bolasi Tanod Incident Blotter and Patrol Log
-- SQLite schema. Dates are stored as local Philippine time text: 'YYYY-MM-DD HH:MM'.

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS puroks (
  id          INTEGER PRIMARY KEY,
  code        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL UNIQUE,
  landmark    TEXT,
  lat         REAL NOT NULL,
  lng         REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id             INTEGER PRIMARY KEY,
  full_name      TEXT NOT NULL,
  username       TEXT NOT NULL UNIQUE COLLATE NOCASE,
  email          TEXT UNIQUE COLLATE NOCASE,
  phone          TEXT,
  role           TEXT NOT NULL CHECK (role IN ('tanod', 'secretary', 'captain')),
  badge_no       TEXT UNIQUE,
  purok_id       INTEGER REFERENCES puroks(id) ON DELETE SET NULL,
  status         TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('pending', 'active', 'disabled')),
  password_hash  TEXT NOT NULL,
  last_login_at  TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now', '+8 hours')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE TABLE IF NOT EXISTS patrol_shifts (
  id           INTEGER PRIMARY KEY,
  shift_code   TEXT NOT NULL UNIQUE,
  shift_date   TEXT NOT NULL,
  shift_type   TEXT NOT NULL CHECK (shift_type IN ('day', 'night', 'graveyard')),
  starts_at    TEXT NOT NULL,
  ends_at      TEXT NOT NULL,
  leader_id    INTEGER NOT NULL REFERENCES users(id),
  route        TEXT NOT NULL DEFAULT '',
  status       TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'ongoing', 'completed', 'cancelled')),
  remarks      TEXT,
  started_at   TEXT,
  ended_at     TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', '+8 hours')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE TABLE IF NOT EXISTS patrol_members (
  shift_id  INTEGER NOT NULL REFERENCES patrol_shifts(id) ON DELETE CASCADE,
  user_id   INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (shift_id, user_id)
);

CREATE TABLE IF NOT EXISTS incidents (
  id               INTEGER PRIMARY KEY,
  blotter_no       TEXT NOT NULL UNIQUE,
  category         TEXT NOT NULL,
  title            TEXT NOT NULL,
  narrative        TEXT NOT NULL,
  incident_at      TEXT NOT NULL,
  purok_id         INTEGER NOT NULL REFERENCES puroks(id),
  location_detail  TEXT,
  lat              REAL,
  lng              REAL,
  status           TEXT NOT NULL DEFAULT 'filed'
                   CHECK (status IN ('filed', 'under_mediation', 'settled', 'endorsed_police', 'dismissed', 'cfa_issued')),
  action_taken     TEXT,
  patrol_shift_id  INTEGER REFERENCES patrol_shifts(id) ON DELETE SET NULL,
  recorded_by      INTEGER NOT NULL REFERENCES users(id),
  -- Katarungang Pambarangay (Lupon) stage while under mediation: 'mediation' by the
  -- Punong Barangay (15 days), then 'conciliation' by the Pangkat (15 days, +15 once).
  kp_stage         TEXT CHECK (kp_stage IS NULL OR kp_stage IN ('mediation', 'conciliation')),
  kp_started_at    TEXT,
  kp_extended      INTEGER NOT NULL DEFAULT 0,
  -- Certificate to File Action, when the Lupon could not settle the case
  cfa_no           TEXT UNIQUE,
  cfa_issued_at    TEXT,
  cfa_issued_by    INTEGER REFERENCES users(id),
  -- A blotter entry is never deleted: it is voided with a reason and stays on record.
  voided_at        TEXT,
  voided_by        INTEGER REFERENCES users(id),
  void_reason      TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now', '+8 hours')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

-- One record per person who comes to the barangay hall, so every blotter entry of the same
-- complainant can be tracked. Like the desk at the hall, the office checks a valid ID before
-- the case can move on (mediation, hearings, certificates). The ID photo is optional: many
-- barangays only look at the ID and copy its number.
CREATE TABLE IF NOT EXISTS residents (
  id           INTEGER PRIMARY KEY,
  full_name    TEXT NOT NULL,
  birthdate    TEXT,
  sex          TEXT CHECK (sex IS NULL OR sex IN ('M', 'F')),
  contact_no   TEXT,
  email        TEXT,
  notify_ok    INTEGER NOT NULL DEFAULT 0 CHECK (notify_ok IN (0, 1)),
  consent_at   TEXT,                         -- when they agreed to receive updates (proof of consent, RA 10173)
  consent_by   INTEGER REFERENCES users(id), -- who recorded it
  address      TEXT,
  purok_id     INTEGER REFERENCES puroks(id),
  is_resident  INTEGER NOT NULL DEFAULT 1 CHECK (is_resident IN (0, 1)),
  id_type      TEXT,
  id_number    TEXT,
  id_file      TEXT UNIQUE,
  id_mime      TEXT,
  id_status    TEXT NOT NULL DEFAULT 'unverified' CHECK (id_status IN ('unverified', 'verified', 'rejected')),
  id_note      TEXT,
  verified_by  INTEGER REFERENCES users(id),
  verified_at  TEXT,
  created_by   INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL,
  updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS incident_parties (
  id           INTEGER PRIMARY KEY,
  incident_id  INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  party_role   TEXT NOT NULL CHECK (party_role IN ('complainant', 'respondent', 'witness')),
  full_name    TEXT NOT NULL,
  age          INTEGER CHECK (age IS NULL OR (age BETWEEN 1 AND 120)),
  sex          TEXT CHECK (sex IS NULL OR sex IN ('M', 'F')),
  address      TEXT,
  contact_no   TEXT,
  resident_id  INTEGER REFERENCES residents(id)
);

CREATE TABLE IF NOT EXISTS incident_status_history (
  id           INTEGER PRIMARY KEY,
  incident_id  INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  from_status  TEXT,
  to_status    TEXT NOT NULL,
  remarks      TEXT,
  changed_by   INTEGER NOT NULL REFERENCES users(id),
  changed_at   TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE TABLE IF NOT EXISTS patrol_entries (
  id           INTEGER PRIMARY KEY,
  shift_id     INTEGER NOT NULL REFERENCES patrol_shifts(id) ON DELETE CASCADE,
  logged_at    TEXT NOT NULL,
  purok_id     INTEGER NOT NULL REFERENCES puroks(id),
  entry_type   TEXT NOT NULL CHECK (entry_type IN ('routine', 'observation', 'incident', 'assistance')),
  observation  TEXT NOT NULL,
  incident_id  INTEGER REFERENCES incidents(id) ON DELETE SET NULL,
  logged_by    INTEGER NOT NULL REFERENCES users(id),
  created_at   TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id          INTEGER PRIMARY KEY,
  user_id     INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action      TEXT NOT NULL,
  entity      TEXT NOT NULL,
  entity_id   INTEGER,
  details     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now', '+8 hours'))
);

-- Login sessions. The cookie holds a signed session id; logging out (or a password change,
-- or disabling the account) revokes the row, so a copied cookie stops working at once.
CREATE TABLE IF NOT EXISTS sessions (
  id          TEXT PRIMARY KEY,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  revoked_at  TEXT,
  ip          TEXT,
  user_agent  TEXT
);

-- Failed logins, counted per username (and loosely per IP) for the lockout.
CREATE TABLE IF NOT EXISTS login_failures (
  id          INTEGER PRIMARY KEY,
  username    TEXT NOT NULL COLLATE NOCASE,
  ip          TEXT,
  failed_at   TEXT NOT NULL
);

-- Lupon hearings (mediation by the Punong Barangay, conciliation by the Pangkat).
CREATE TABLE IF NOT EXISTS hearings (
  id                 INTEGER PRIMARY KEY,
  incident_id        INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  stage              TEXT NOT NULL CHECK (stage IN ('mediation', 'conciliation')),
  scheduled_at       TEXT NOT NULL,
  venue              TEXT NOT NULL DEFAULT 'Barangay Hall',
  status             TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'held', 'postponed', 'no_show', 'cancelled')),
  summons_served_at  TEXT,
  reminder_sent_at   TEXT,  -- the day-before reminder to the complainants
  notes              TEXT,
  created_by         INTEGER NOT NULL REFERENCES users(id),
  created_at         TEXT NOT NULL
);

-- Amicable settlement (kasunduan). Either party may repudiate it within 10 days.
CREATE TABLE IF NOT EXISTS settlements (
  id                  INTEGER PRIMARY KEY,
  incident_id         INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  stage               TEXT NOT NULL CHECK (stage IN ('mediation', 'conciliation')),
  terms               TEXT NOT NULL,
  agreed_at           TEXT NOT NULL,
  repudiation_until   TEXT NOT NULL,
  repudiated_at       TEXT,
  repudiation_reason  TEXT,
  recorded_by         INTEGER NOT NULL REFERENCES users(id),
  created_at          TEXT NOT NULL
);

-- Photos and documents attached to a blotter entry (files are kept in data/uploads).
CREATE TABLE IF NOT EXISTS attachments (
  id           INTEGER PRIMARY KEY,
  incident_id  INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  file_name    TEXT NOT NULL,
  mime         TEXT NOT NULL,
  size         INTEGER NOT NULL,
  stored_name  TEXT NOT NULL UNIQUE,
  caption      TEXT,
  uploaded_by  INTEGER NOT NULL REFERENCES users(id),
  uploaded_at  TEXT NOT NULL
);

-- Case updates emailed to complainants and respondents: sent by the system (Mailjet), or opened in the
-- secretary's own email app. Only the case status is sent, never the narrative.
CREATE TABLE IF NOT EXISTS notifications (
  id           INTEGER PRIMARY KEY,
  incident_id  INTEGER NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  resident_id  INTEGER REFERENCES residents(id),
  party_role   TEXT CHECK (party_role IS NULL OR party_role IN ('complainant', 'respondent')),
  channel      TEXT NOT NULL CHECK (channel IN ('email', 'email_manual')),
  event        TEXT NOT NULL,
  recipient    TEXT,
  subject      TEXT,
  body         TEXT NOT NULL,
  status       TEXT NOT NULL CHECK (status IN ('queued', 'sent', 'failed', 'skipped', 'opened')),
  error        TEXT,
  created_by   INTEGER REFERENCES users(id),
  created_at   TEXT NOT NULL,
  sent_at      TEXT
);

CREATE INDEX IF NOT EXISTS idx_incidents_incident_at ON incidents(incident_at);
CREATE INDEX IF NOT EXISTS idx_incidents_purok ON incidents(purok_id);
CREATE INDEX IF NOT EXISTS idx_incidents_status ON incidents(status);
CREATE INDEX IF NOT EXISTS idx_parties_incident ON incident_parties(incident_id);
CREATE INDEX IF NOT EXISTS idx_shifts_date ON patrol_shifts(shift_date);
CREATE INDEX IF NOT EXISTS idx_entries_shift ON patrol_entries(shift_id);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_login_failures ON login_failures(username, failed_at);
CREATE INDEX IF NOT EXISTS idx_hearings_incident ON hearings(incident_id);
CREATE INDEX IF NOT EXISTS idx_settlements_incident ON settlements(incident_id);
CREATE INDEX IF NOT EXISTS idx_attachments_incident ON attachments(incident_id);
CREATE INDEX IF NOT EXISTS idx_parties_name ON incident_parties(full_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_parties_resident ON incident_parties(resident_id);
CREATE INDEX IF NOT EXISTS idx_residents_name ON residents(full_name COLLATE NOCASE);
CREATE INDEX IF NOT EXISTS idx_residents_status ON residents(id_status);
CREATE INDEX IF NOT EXISTS idx_notifications_incident ON notifications(incident_id);

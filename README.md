# Barangay Bolasi Tanod Incident Blotter and Patrol Log

A Node.js web system that replaces the paper blotter book and patrol logbook of the Barangay Peacekeeping Action Team (tanods) of **Barangay Bolasi, San Fabian, Pangasinan**.

**Live URL:** https://bolasi-tanod-blotter.onrender.com (Render free tier: the first visit after 15 idle minutes takes about a minute)
**Case study:** ELEC3 CS-15 · Pangasinan State University · BSIT IV · SY 2026-2027

![Node.js 22.13+](https://img.shields.io/badge/Node.js-22.13%2B-339933) ![Express 5](https://img.shields.io/badge/Express-5-000000) ![SQLite](https://img.shields.io/badge/SQLite-node%3Asqlite-003B57) ![Tests](https://img.shields.io/badge/tests-node%3Atest-informational)

---

## Table of contents

1. [Project title, description, live URL](#barangay-bolasi-tanod-incident-blotter-and-patrol-log)
2. [Problem statement, objectives and intended users](#2-problem-statement-objectives-and-intended-users)
3. [Features](#3-features)
4. [Tech stack](#4-tech-stack)
5. [System architecture](#5-system-architecture)
6. [Course topics map](#6-course-topics-map)
7. [RESTful API](#7-restful-api)
8. [External APIs](#8-external-apis)
9. [Installation and run](#9-installation-and-run)
10. [Environment variables](#10-environment-variables)
11. [Database setup and sample data](#11-database-setup-and-sample-data)
12. [Testing](#12-testing)
13. [Deployment](#13-deployment)
14. [AI Slop vs. engineered comparison](#14-ai-slop-vs-engineered-comparison)
15. [AI usage disclosure](#15-ai-usage-disclosure)
16. [Contributors](#16-contributors)

---

## 2. Problem statement, objectives and intended users

**Problem.** Barangay tanods write incident reports and patrol logs by hand in a logbook. Old records are hard to find ("when was the last fight at the basketball court?"), totals for the monthly report to the municipality are counted by hand, and nobody can easily see whether a complaint was settled at the barangay or endorsed to the police.

**Objectives**

1. Record every incident as a searchable blotter entry with category, date and time, purok, exact place, map pin and the people involved (complainant, respondent, witnesses).
2. Track each case through the barangay process: **Filed → Under mediation → Settled / Endorsed to police / Dismissed**, with a history of who changed what and why.
3. Keep a patrol shift log: who is on duty, the route, and time-stamped observations during the shift.
4. Search records by date range, purok, category, status and name.
5. Produce the monthly incident summary (totals by category, purok and status, patrol hours) as a page, CSV and PDF.

**Intended users**

| Role | What they do |
|---|---|
| Barangay Tanod | Files blotter entries, schedules and runs patrols, writes patrol log entries |
| Barangay Secretary | Moves cases to mediation and settlement, manages the patrol roster, exports reports |
| Barangay Captain (Punong Barangay) | Everything above, plus endorsing to police, dismissing, deleting, approving new accounts and reading the audit trail |

## 3. Features

| Feature | Screenshot |
|---|---|
| **Login** with field errors and a lockout after repeated wrong passwords. Sample accounts are listed in section 11 (all use the password `Bolasi@2026`) | ![Login](docs/screenshots/01-login.jpg) |
| **Dashboard** with this month's numbers, a 6-month trend, top categories, recent entries and patrols on duty (different per role) | ![Dashboard](docs/screenshots/02-dashboard.jpg) |
| **Blotter search** by text, date range, purok, category, status and "only mine"; filters are kept in the URL | ![Blotter search](docs/screenshots/03-blotter-search.jpg) |
| **Blotter entry** with parties, status workflow buttons for the user's role, history timeline, map, print, edit and void (entries are never deleted) | ![Blotter entry](docs/screenshots/04-blotter-entry.jpg) |
| **Patrol log** with day/afternoon/graveyard shifts, the buddy-system rule, and overlap checks | ![Patrol log](docs/screenshots/05-patrol-log.jpg) |
| **Monthly report** by category, purok and status, highlights, patrol hours, print, CSV and PDF | ![Monthly report](docs/screenshots/06-monthly-report.jpg) |
| **Users and approvals** (captain): approve self-registered tanods, add, edit, disable or delete accounts | ![Users](docs/screenshots/07-users-approvals.jpg) |
| **Works on phones**: drawer menu, and tables become cards | ![Phone patrol](docs/screenshots/08-phone-patrol.jpg) ![Phone dashboard](docs/screenshots/09-phone-dashboard.jpg) |

**Real barangay workflow (added for actual use)**

- **Lupon (Katarungang Pambarangay):** moving a case to mediation starts the Punong Barangay's 15-day clock; the office schedules hearings, prints the **summons**, records results, refers the case to the **Pangkat** (new 15 days, the captain may extend once by 15), records the **amicable settlement (kasunduan)** with its 10-day repudiation window, and the captain issues a numbered **Certificate to File Action** (`CFA-YYYY-NNNN`). The office dashboard lists the nearest deadlines (overdue in red) and coming hearings.
- **Printable documents** (PDF): certified true copy of a blotter entry, summons, kasunduan and certificate to file action, each with the letterhead and signature lines. Every print is in the audit trail.
- **Void instead of delete:** only the captain can void an entry, with a written reason. It stays on record but leaves lists, the map and reports; the office can still find it with the "Voided entries" filter.
- **Attachments:** photos (JPG, PNG, WEBP) and PDFs up to 5 MB, 10 per entry. The real file type is checked from the file itself. Only the captain can remove one, and that is audited.
- **Residents and IDs** (instructor's requirement): one record per person, linked to every blotter entry they appear in, so each complainant's records can be tracked. The office checks a **valid ID** in two steps (record the ID type and number, then verify it; a photo is optional). Filing is never blocked, but **mediation, hearings, settlement, the CFA and certified copies wait** until every complainant's ID is verified. Tanods only see the last 4 characters of an ID number; ID photos are office-only and every view is audited.
- **Email updates to both sides:** the **complainant** (who filed it) and the **respondent** (the person complained about, summoned to the same hearings under Katarungang Pambarangay). Each update says the **status, the date of the last change and the next step** (never the narrative or the other side's details):
  - **Automatic email** (Mailjet) on each case update, only to people who agreed. Consent is recorded with the date and who recorded it (RA 10173).
  - **Hearing reminder** the day before each hearing.
  - **Email update** button: the secretary picks a **ready-made message** (blotter update, hearing reminder, "please bring a valid ID", "please come to the barangay hall"), edits it if needed, and presses **Send email now**; an **Email sent** pop-up confirms it. Without Mailjet keys it opens their own email app instead.
  - The respondent's emails have their own wording ("reklamo laban sa inyo", a summons to the hearing and what happens if they do not come) and never an ID reminder. ID notices go to complainants only.
  - Each person on the entry shows two checks, **Email on record** and **Agreed to updates**. **Add email** saves the email and consent right there, without leaving the entry. If the person has no resident record yet (most respondents), it makes one; the purok is read from the address ("Purok 3, …").
  - **Emails sent** page (secretary, captain): every email with its status, searchable by name, email, blotter no. or subject, filterable by Sent / Failed / Not sent and by complainant or respondent. Each resident page also lists the emails that person received.
- **Person records** (secretary, captain): search a name across every entry, even people without a resident record, flagging repeat respondents.
- **Privacy (RA 10173):** a tanod sees ages, addresses, contact numbers and attachments only on entries they recorded. Privacy notice at `/privacy`, linked from the login page and the blotter form.
- **Accounts:** server-side sessions, so logging out (or a password change, or a disabled account) ends the session at once; **My account** page to change your own password and log out other devices; lockout after 5 wrong passwords **per username** (stored in the database), so one person's mistakes on the hall Wi-Fi do not lock out everyone.
- **Weak signal:** the new-entry form saves a draft on the phone as you type and offers to continue it later; if Save fails for lack of signal, nothing is lost. Drafts are erased on logout or after 3 days.
- **Backups:** a copy of the database every day (newest 30 kept), `npm run backup` on demand, and a captain-only download on the Audit page.

**Why it works this way** (questions the panel may ask)

- *Why is filing not blocked when the complainant has no ID?* The blotter records what happened; the barangay cannot refuse to record a complaint. Only the next steps wait for the ID.
- *Why are ID numbers hidden from tanods?* Least privilege: tanods file entries, the office checks identity.
- *Why only the complainant gets updates?* The respondent is told through the summons, which the tanod serves in person (Katarungang Pambarangay). Texting the other party's details would be a privacy risk.
- *Why email and not text?* Email is free through Mailjet and works on Render's free plan. Text messages need a paid provider (Twilio's trial refused Philippine numbers at sign-up), so we dropped them.

Other features: incident map (Leaflet + OpenStreetMap) with pins colored by status, landmark search through Nominatim, a PSGC barangay picker that fills in addresses, self-registration with captain approval, an audit trail, and light and dark mode that follows the phone or PC setting.

## 4. Tech stack

| Part | Choice |
|---|---|
| Language and runtime | JavaScript (ES Modules) on **Node.js 22.13+** (22 or 24 LTS) |
| Web framework | **Express 5** |
| Database | **SQLite** through Node's built-in `node:sqlite` module (no native package to compile, so installs work on any PC) |
| Frontend | HTML pages + vanilla ES module JavaScript, **Tailwind CSS 4** (built CSS committed in `public/css/app.css`), Public Sans font |
| Frontend libraries | Leaflet 1.9 (maps), Chart.js 4 (charts), both served from `node_modules`, no CDN |
| npm packages | `express`, `helmet`, `cors`, `cookie-parser`, `pdfkit`, `leaflet`, `chart.js`, `@fontsource-variable/public-sans` |
| Dev packages | `supertest`, `tailwindcss`, `@tailwindcss/cli` |
| Built-in modules | `node:sqlite`, `fs`, `fs/promises`, `path`, `url`, `crypto`, `events`, `node:test`, `node:assert` |
| Testing | **Node.js built-in test runner** (`node --test`) + **Supertest** |
| Hosting | **Render** free web service (`render.yaml` included) |

> Our sign-up sheet listed "Jest + Supertest". We use `node:test` + Supertest instead because section 4 of the project guide requires the Node.js built-in test runner for `npm test`.

## 5. System architecture

Full page: **[`/architecture`](docs/architecture.html)** in the running system, and `docs/architecture.html` in this repository (open it in a browser; it supports dark mode and phones).

```
 Users (tanod · secretary · captain · new tanod)
        │  HTTPS · browser
 Hosting: Render web service  ─── GitHub (auto-deploy from main)
        │  HTML · CSS · ES module JS
 Frontend (public/): pages + core.js + Leaflet + Chart.js + Tailwind
        │  fetch() · JSON · httpOnly session cookie
 Backend (src/): Express 5
   middleware → routes (/api) → controllers → services → db
        │  SQL prepared statements · transactions
 Data: SQLite (users, puroks, incidents, incident_parties,
       incident_status_history, patrol_shifts, patrol_members,
       patrol_entries, audit_logs)
        │  HTTPS · server-side fetch with 5 s timeout + cache
 External: PSGC API (psgc.gitlab.io) · Nominatim · OpenStreetMap tiles
```

Folder layout:

```
src/
  server.js              starts the app (PORT, auto-seed)
  app.js                 Express app: middleware, /api, pages, static files
  config.js              environment variables
  routes/                one router per resource (+ index.js)
  controllers/           request handlers
  services/              business rules (pure) + data services + external APIs
  middleware/            auth, requestLogger, validate, rateLimit, errorHandler
  validators/schemas.js  request body/query schemas
  db/                    schema.sql, index.js, seed.js, seedData.js
  utils/                 dates, validate, errors, password, token, codes, csv, cache, http
  styles/input.css       Tailwind source
public/                  HTML pages, css/app.css, js/core.js, js/pages/*.js, img/
test/                    *.test.js (run by npm test)
test-support/            test helpers and the shared slop/engineered contract
ai-slop/                 unreviewed AI version for the comparison (never deployed)
docs/                    architecture.html, test results, screenshots
data/psgc-fallback.json  saved PSGC list (offline fallback)
```

## 6. Course topics map

| Syllabus topic | Where it is used (file → function) |
|---|---|
| Variables, constants, data types, operators, conditionals, loops, arrays, objects | `src/services/reportRules.js` → `buildMonthlySummary()` (for...of loop, object counters, ternaries); `src/services/incidentRules.js` → `TRANSITIONS`, `CATEGORIES` (frozen constant objects/arrays); `src/db/seed.js` → `seedDatabase()` (nested loops) |
| Functions and methods: parameters, return values, arrow functions, string/array/object methods | `reportRules.js` → `countBy()` (`Object.entries`, `map`, `sort`, `localeCompare`), `percent()`; `incidentRules.js` → `allowedNextStatuses()` (`filter`, `map`, `includes`); `utils/csv.js` → `toCsv()` (`map`, `join`, `replaceAll`); `utils/codes.js` → `blotterNumber()` (`padStart`) |
| Callback functions (array callbacks, event handlers, Node.js callback API) | `utils/password.js` → `hashPassword()` uses `crypto.scrypt(password, salt, len, callback)`; `services/psgcService.js` → `loadFallback()` uses `fs.readFile(path, cb)`; `services/auditService.js` → `auditBus.on('audit', listener)` and `fs.appendFile(file, line, cb)`; `middleware/requestLogger.js` → `res.on('finish', cb)`; browser `addEventListener` in `public/js/pages/*.js` |
| Synchronous vs. asynchronous, blocking vs. non-blocking | **Async:** password hashing (`hashPassword`), PSGC/Nominatim calls (`fetchJson`), CSV archive (`exportMonthlyCsv` with `fs/promises`), access log write stream. **Sync helper:** `utils/dates.js` (pure string math), and `db/index.js` → `getDb()` reads `schema.sql` with `readFileSync` **once at startup**, before the server accepts requests. `node:sqlite` queries are synchronous but each one is a sub-millisecond indexed lookup on a local file (see comment in `src/db/index.js`). |
| Promises: `.then()`, `.catch()`, `.finally()` and `async/await` | `.then/.catch/.finally` chain: `services/psgcService.js` → `getMunicipalities()`; `src/db/seed.js` (CLI run); `public/js/pages/incident-form.js` (patrol list). `async/await`: `geocodeService.searchPlace()`, `userService.authenticate()`, `psgcService.getBarangays()`, controllers |
| Error handling: `throw`, `try...catch...finally`, errors in async code | `utils/errors.js` (AppError, ValidationError, AuthError, ForbiddenError, NotFoundError, ConflictError, ExternalServiceError); `utils/http.js` → `fetchJson()` (try/catch around fetch and JSON); `psgcService.getBarangays()` (catch → offline copy); `public/js/core.js` → `withBusy()` (try/finally); **one error-handling middleware**: `middleware/errorHandler.js` → `errorHandler(err, req, res, next)` |
| Modules: ES Modules and CommonJS awareness | `"type": "module"` in `package.json`; every file uses `import/export`. `config.js` rebuilds `__dirname` from `import.meta.url` (not available in ESM). `pdfkit` and `cookie-parser` are CommonJS packages loaded with a default `import`. |
| npm and package.json | `dependencies`, `devDependencies`, and scripts `prestart`, `start`, `dev`, `test`, `seed`, `test:slop`, `build:css` |
| Built-in modules: `node:sqlite`, `fs`, `path`, `events`, `crypto`, `url` | `node:sqlite`: db/index (`DatabaseSync`); `fs`: auditService, requestLogger (`createWriteStream`), reportService (`fs/promises`), db/index; `path`: config, app; `events`: auditService (`EventEmitter`); `crypto`: utils/password (scrypt, `timingSafeEqual`), utils/token (HMAC), utils/codes (`randomBytes`); `url`: config (`fileURLToPath`), seed (`pathToFileURL`) |
| Web server, HTTP methods, REST, endpoints, JSON | `src/routes/*.routes.js`: GET, POST, PUT, PATCH, DELETE under `/api` (see section 7) |
| Middleware: built-in, custom, third-party, error-handling | `src/app.js` → `createApp()`: built-in `express.json`, `express.static`; third-party `helmet`, `cors`, `cookie-parser`; custom `requestLogger`, `loadUser`, `requireAuth`, `requireRole`, `requirePageLogin`, `rateLimit`, `validateBody`, `validateQuery`, `requireJson`; error handler `errorHandler` |
| Git and GitHub | This repository: feature branches, pull requests and contributors (section 16) |

## 7. RESTful API

All endpoints are under `/api`, take and return JSON, and use one error format:

```json
{ "error": "Title must be at least 5 characters", "details": [{ "field": "title", "message": "Title must be at least 5 characters" }] }
```

`details` only appears for validation errors. Status codes: `200` OK, `201` created, `204` deleted/no content, `400` validation, `401` not logged in, `403` wrong role, `404` not found, `409` conflict (duplicate, overlap, has records), `415` body not JSON, `429` too many login attempts, `502` outside API down, `500` unexpected.

Authentication is an httpOnly, SameSite=Lax cookie (`tanod_session`) set by `POST /api/auth/login`.

### Auth

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| POST | `/api/auth/register` | Tanod sign-up (stays pending) | `{ full_name, username, password, confirm_password, email?, phone?, purok_id? }` | `201 { "user": { "id": 65, "role": "tanod", "status": "pending" }, "message": "..." }` | Public |
| POST | `/api/auth/login` | Log in, sets cookie | `{ username, password }` | `200 { "user": { "id": 41, "full_name": "...", "role": "tanod" } }` | Public |
| POST | `/api/auth/logout` | Log out | none | `204` | Any |
| GET | `/api/auth/me` | Current user | none | `200 { "user": {...} }` | Logged in |
| POST | `/api/auth/password` | Change my password (other devices are logged out) | `{ current_password, password, confirm_password }` | `200 { "message": "Password changed.", "other_sessions_ended": 1 }` | Logged in |
| GET | `/api/auth/sessions` | Where I am logged in | none | `200 { "data": [{ "created_at": "...", "current": true }] }` | Logged in |
| POST | `/api/auth/sessions/logout-others` | Log out my other devices | none | `200 { "ended": 2 }` | Logged in |
| GET | `/api/auth/demo-accounts` | Test accounts (only when `DEMO_MODE=true`) | none | `200 { "enabled": true, "password": "...", "accounts": [...] }` | Public |

### Incidents (blotter)

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/incidents` | Search. Query: `from`, `to` (YYYY-MM-DD), `purok_id`, `category`, `status`, `q`, `mine`, `page`, `limit` | none | `200 { "data": [{ "id": 72, "blotter_no": "BLT-2026-0072-S072", "status": "filed", ... }], "pagination": { "page": 1, "limit": 20, "total": 72, "pages": 4 } }` | Any logged in |
| GET | `/api/incidents/map` | Pinned entries for the map (same filters) | none | `200 { "data": [{ "id": 5, "lat": 16.149, "lng": 120.424, "status": "settled", ... }] }` | Any logged in |
| GET | `/api/incidents/:id` | One entry with parties, history, permissions | none | `200 { "incident": { ..., "parties": [...], "history": [...], "permissions": { "canEdit": true, "nextStatuses": [...] } } }` | Any logged in |
| POST | `/api/incidents` | New entry | `{ category, title, narrative, incident_at, purok_id, location_detail?, lat?, lng?, action_taken?, patrol_shift_id?, parties: [{ party_role, full_name, age?, sex?, address?, contact_no? }] }` | `201 { "incident": { "id": 73, "blotter_no": "BLT-2026-0073-FC2F", "status": "filed", ... } }` | Any logged in |
| PUT | `/api/incidents/:id` | Replace details and parties | same as POST | `200 { "incident": {...} }` | Own tanod while filed; secretary/captain while open |
| PATCH | `/api/incidents/:id/status` | Change case status | `{ status, remarks? }` (remarks required to settle, endorse, dismiss) | `200 { "incident": { "status": "under_mediation", ... } }` | Secretary: mediation, settle. Captain: all |
| DELETE | `/api/incidents/:id` | Refused: entries are never deleted | none | `405` | Nobody |
| POST | `/api/incidents/:id/void` | Void an entry (kept on record) | `{ reason }` (10+ characters) | `200 { "incident": { "voided_at": "...", ... } }` | Captain |
| POST | `/api/incidents/:id/hearings` | Schedule a Lupon hearing | `{ scheduled_at, venue?, notes? }` | `201 { "incident": { "hearings": [...] } }` | Secretary, captain |
| PATCH | `/api/incidents/:id/hearings/:hid` | Record the hearing result | `{ status?, notes?, summons_served_at? }` | `200 { "incident": {...} }` | Secretary, captain |
| POST | `/api/incidents/:id/kp/conciliation` | Refer to the Pangkat (new 15 days) | `{ remarks? }` | `200 { "incident": { "kp": { "stage": "conciliation", "days_left": 15 } } }` | Secretary, captain |
| POST | `/api/incidents/:id/kp/extend` | Extend the Pangkat period once by 15 days | `{ remarks? }` | `200` | Captain |
| GET | `/api/incidents/:id/certified-copy.pdf?purpose=&requested_by=` | Certified true copy | none | `200 application/pdf` | Secretary, captain |
| GET | `/api/incidents/:id/hearings/:hid/summons.pdf` | Summons | none | `200 application/pdf` | Secretary, captain |
| GET | `/api/incidents/:id/settlements/:sid/kasunduan.pdf` | Amicable settlement | none | `200 application/pdf` | Secretary, captain |
| GET | `/api/incidents/:id/cfa.pdf` | Certificate to file action | none | `200 application/pdf` | Secretary, captain |
| POST | `/api/incidents/:id/attachments` | Attach a photo or PDF (raw file body, `X-File-Name` header, `?caption=`) | the file | `201 { "attachment": { "id": 3, "mime": "image/jpeg" } }` | Office, or the tanod who recorded it |
| GET | `/api/incidents/:id/attachments/:aid` | Open an attachment | none | `200 image/* or application/pdf` | Office, or the tanod who recorded it |
| DELETE | `/api/incidents/:id/attachments/:aid` | Remove an attachment (audited) | none | `204` | Captain |
| POST | `/api/incidents/:id/notifications` | Send an email update now (`email`, through Mailjet) or record one opened in the secretary's email app (`email_manual`) | `{ channel: "email"\|"email_manual", resident_id, template?, subject?, body? }` | `201 { "id": 12, "status": "sent" }` (`502` if Mailjet refused it) | Secretary, captain |
| POST | `/api/incidents/:id/parties/:pid/resident` | Give a complainant or respondent with no record a resident record, so their email can be kept | none | `201 { "id": 71, "created": true }` (`200` if already linked) | Secretary, captain |
| PUT | `/api/incidents/:id/parties/:pid/email` | Add or change a complainant's or respondent's email and consent from the entry (makes their resident record if needed) | `{ email, notify_ok }` | `200 { "resident_id": 71, "email": "...", "notify_ok": true }` | Secretary, captain |
| GET | `/api/emails?q=&status=&role=&page=` | Every email sent to complainants and respondents, newest first | none | `200 { "data": [...], "counts": { "sent": 4, ... }, "pagination": {...} }` | Secretary, captain |
| GET | `/api/incidents/people?q=name` | Person lookup across entries | none | `200 { "data": [{ "name": "...", "total": 3, "cases": [...] }] }` | Secretary, captain |

### Patrols

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/patrols` | List. Query: `from`, `to`, `status`, `mine`, `page`, `limit` | none | `200 { "data": [{ "shift_code": "PTL-20261205-N-S086", "status": "ongoing", ... }], "pagination": {...} }` | Any logged in |
| GET | `/api/patrols/:id` | Shift with members, route, entries, permissions | none | `200 { "patrol": { ..., "members": [...], "entries": [...] } }` | Any logged in |
| POST | `/api/patrols` | Schedule a shift | `{ shift_date, shift_type: "day"\|"night"\|"graveyard", leader_id, member_ids: [..], route?: [purok ids], remarks? }` | `201 { "patrol": { "shift_code": "PTL-20261210-D-6247", "status": "scheduled" } }` | Any (a tanod must be a member) |
| PUT | `/api/patrols/:id` | Edit a scheduled shift | same as POST | `200 { "patrol": {...} }` | Creator or secretary/captain |
| PATCH | `/api/patrols/:id/status` | Start, complete or cancel | `{ status: "ongoing"\|"completed"\|"cancelled", remarks? }` | `200 { "patrol": { "status": "ongoing", "started_at": "..." } }` | Members; cancel = secretary/captain |
| DELETE | `/api/patrols/:id` | Delete shift and its log | none | `204` | Secretary, captain |
| POST | `/api/patrols/:id/entries` | Add a log entry (patrol must be ongoing) | `{ purok_id, entry_type, observation, logged_at?, incident_id? }` | `201 { "entry": { "id": 258, "logged_at": "2026-12-05 20:10", ... } }` | Members, secretary, captain |
| DELETE | `/api/patrols/:id/entries/:entryId` | Remove a log entry | none | `204` | Author, secretary, captain |

### Users

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/users/tanods` | Active tanods (patrol member picker) | none | `200 { "data": [...] }` | Any logged in |
| GET | `/api/users` | List. Query: `role`, `status`, `q`, `page`, `limit` | none | `200 { "data": [...], "pagination": {...} }` | Captain |
| GET | `/api/users/:id` | One user | none | `200 { "user": {...} }` | Captain |
| POST | `/api/users` | Create (active) | `{ full_name, username, role, password, email?, phone?, purok_id?, badge_no? }` | `201 { "user": {...} }` | Captain |
| PUT | `/api/users/:id` | Edit (password optional) | same as POST | `200 { "user": {...} }` | Captain |
| PATCH | `/api/users/:id/status` | Approve, disable, enable | `{ status: "active"\|"disabled"\|"pending" }` | `200 { "user": { "status": "active" } }` | Captain |
| DELETE | `/api/users/:id` | Delete (409 if the user has records) | none | `204` | Captain |

### Residents and IDs

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/residents?q=&id_status=&purok_id=&page=` | List with counts per ID status | none | `200 { "data": [...], "counts": { "unverified": 3, "verified": 65 }, "pagination": {...} }` | Any logged in (tanods see masked ID numbers) |
| GET | `/api/residents/options?q=` | Picker on the blotter form | none | `200 { "data": [{ "id": 9, "full_name": "...", "id_status": "verified" }] }` | Any logged in |
| POST | `/api/residents` | Register a person (409 with `existing_id` if they already have a record) | `{ full_name, birthdate?, sex?, contact_no?, email?, notify_ok?, address?, purok_id?, is_resident, id_type?, id_number? }` | `201 { "resident": {...} }` | Any logged in |
| GET | `/api/residents/:id` | Record, all their blotter entries, cases on hold | none | `200 { "resident": {...}, "cases": [...], "on_hold": 1 }` | Secretary, captain |
| PUT | `/api/residents/:id` | Edit (a new ID number sends the ID back for checking) | same as POST | `200 { "resident": {...} }` | Secretary, captain |
| PUT | `/api/residents/:id/id-photo` | Upload an ID photo or scan (raw file body) | the file | `200 { "resident": {...} }` | Any logged in until verified |
| GET | `/api/residents/:id/id-photo` | Open the ID photo (audited) | none | `200 image/* or application/pdf` | Secretary, captain |
| POST | `/api/residents/:id/verification` | Verify or reject the ID | `{ decision: "verified"\|"rejected", note? }` (note required to reject) | `200 { "resident": { "id_status": "verified" } }` | Secretary, captain |

### Reports, lookups and system

| Method | Path | Description | Request body | Sample response | Role |
|---|---|---|---|---|---|
| GET | `/api/reports/dashboard` | Dashboard numbers | none | `200 { "stats": { "incidentsThisMonth": 11, ... }, "trend": [...] }` | Any logged in |
| GET | `/api/reports/monthly?month=YYYY-MM` | Monthly summary | none | `200 { "totals": { "incidents": 9, "settlementRate": 44.4 }, "byCategory": [...], "byPurok": [...] }` | Any logged in |
| GET | `/api/reports/monthly.csv?month=YYYY-MM` | CSV download (also saved in `exports/`) | none | `200 text/csv` | Secretary, captain |
| GET | `/api/reports/monthly.pdf?month=YYYY-MM` | PDF report (pdfkit) | none | `200 application/pdf` | Secretary, captain |
| GET | `/api/puroks` | Puroks with incident counts | none | `200 { "data": [{ "id": 1, "name": "Purok 1", ... }] }` | Public |
| GET | `/api/meta` | Dropdown values (categories, statuses, shift types) | none | `200 { "categories": [...], "statuses": [...] }` | Public |
| GET | `/api/psgc/municipalities?province=015500000` | Towns of a province (PSGC) | none | `200 { "source": "psgc-api", "data": [{ "code": "015533000", "name": "San Fabian" }] }` | Public |
| GET | `/api/psgc/barangays?municipality=015533000` | Barangays of a town (PSGC) | none | `200 { "source": "cache", "data": [{ "code": "015533009", "name": "Bolasi" }] }` | Public |
| GET | `/api/geo/search?q=...` | Landmark search in San Fabian (Nominatim) | none | `200 { "source": "nominatim", "results": [{ "name": "...", "lat": 16.15, "lng": 120.42 }] }` | Logged in |
| GET | `/api/geo/reverse?lat=..&lng=..` | Pin to address (Nominatim) | none | `200 { "result": { "name": "..." } }` | Logged in |
| GET | `/api/audit?page=1&entity=incident` | Audit trail | none | `200 { "data": [...], "pagination": {...} }` | Captain |
| GET | `/api/backups` | List database backups | none | `200 { "data": [{ "name": "tanod-2026-12-10-0715.db", "size": 339968 }] }` | Captain |
| POST | `/api/backups` | Back up now | none | `201 { "backup": {...} }` | Captain |
| GET | `/api/backups/:name` | Download a backup (audited) | none | `200 application/octet-stream` | Captain |
| GET | `/api/health` | Health check (used by Render) | none | `200 { "status": "ok", "users": 45 }` | Public |

**Try it** with Postman, Thunder Client or curl:

```bash
curl -c cookies.txt -H "Content-Type: application/json" \
  -d '{"username":"secretary01","password":"Bolasi@2026"}' http://localhost:3000/api/auth/login
curl -b cookies.txt "http://localhost:3000/api/incidents?purok_id=3&from=2026-11-01&to=2026-11-30"
```

## 8. External APIs

| API | Link | What we use it for | Key needed |
|---|---|---|---|
| PSGC (Philippine Standard Geographic Code, PSA data) | https://psgc.gitlab.io/api/ | Address helper on the blotter form: towns of Pangasinan and barangays of San Fabian (Bolasi = `015533009`) | No |
| Nominatim (OpenStreetMap) | https://nominatim.org/release-docs/latest/api/Search/ | Landmark search and pin-to-address for incident locations, limited to San Fabian | No (needs a User-Agent with contact email) |
| OpenStreetMap tiles + Leaflet | https://www.openstreetmap.org/copyright · https://leafletjs.com | Maps on the form, entry page and incident map | No |
| Mailjet Send API v3.1 | https://dev.mailjet.com/email/guides/send-api-v31/ | Automatic case updates and hearing reminders by email | Yes (Render env only) |

How we follow the rules in section 6 of the guide:

- The browser never calls PSGC or Nominatim directly; it calls our `/api/psgc/*` and `/api/geo/*` routes.
- `src/utils/http.js` → `fetchJson()` uses `AbortSignal.timeout(5000)`, checks `response.ok` and HTTP 429, and turns every failure into a friendly `502` message. The server never crashes when an API is down (tested).
- **Caching:** PSGC answers are cached for 24 hours, Nominatim for 7 days (`src/utils/cache.js`).
- **Nominatim policy:** at most one request per second (`waitForTurn()` in `geocodeService.js`), an identifying `User-Agent`, and results limited to a box around San Fabian.
- **Mailjet** is called over HTTPS with an 8-second timeout. Automatic emails go out after the response is sent, so a slow or failed email never blocks or undoes a case update. Without keys it is off and nothing breaks. In tests it is replaced by a local fake server (`test/api.notifications.test.js`).
- **PSGC fallback:** if the PSGC API is down, `data/psgc-fallback.json` (saved Pangasinan and San Fabian lists) keeps the picker working.

**Payments:** none. CS-15 does not collect money, so no payment provider is connected (rubric criterion 5 is then scored on the external API only).

## 9. Installation and run

Requirements: **Node.js 22.13 or newer** (22 LTS or 24 LTS recommended; `node:sqlite` is built in from 22.13) and Git.

Node prints `ExperimentalWarning: SQLite is an experimental feature` at startup. That is expected: Node marks its built-in SQLite module as experimental, and it works normally.

```bash
git clone https://github.com/<owner>/<repo>.git
cd <repo>
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
npm start                     # runs npm install (prestart), then starts the server
```

Open http://localhost:3000 and log in with a test account (section 11).

| Command | What it does |
|---|---|
| `npm start` | `prestart` runs `npm install`, then `node src/server.js`. Used on Render and on presentation day. |
| `npm run dev` | `node --watch --env-file=.env src/server.js`: local development, restarts on every save. Needs a `.env` file (copy `.env.example`). |
| `npm test` | Runs every `test/*.test.js` with the Node.js built-in test runner. |
| `npm run seed` | Deletes all data and loads fresh sample data. |
| `npm run test:slop` | Runs the same feature checks on the engineered app and the AI slop app (the slop app is expected to fail). |
| `npm run build:css` | Rebuilds `public/css/app.css` from `src/styles/input.css` after changing Tailwind classes. |

The database is created automatically at `data/tanod.db` on first start and filled with sample data when it is empty.

## 10. Environment variables

Matches `.env.example`. `SESSION_SECRET` and the Mailjet keys are secret: set them in the Render dashboard, never in GitHub.

| Variable | Example | Required | Purpose |
|---|---|---|---|
| `PORT` | `3000` | No (default 3000) | Port to listen on; Render sets its own |
| `NODE_ENV` | `development` / `production` | No | `production` turns on secure cookies, HSTS and hides internal error text |
| `SESSION_SECRET` | long random string | Yes in production | Signs login cookies. Generate: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `DB_PATH` | blank | No | SQLite file path (default `data/tanod.db`; tests use `:memory:`) |
| `AUTO_SEED` | `true` | No | Load sample data when the database is empty |
| `DEMO_MODE` | `true` | No | Show the test-account helper on the login page (turn off for real use) |
| `NOMINATIM_USER_AGENT` | `TanodBlotter/1.0 (ELEC3 class project; contact: you@example.com)` | Yes (put your email) | Required by the Nominatim usage policy |
| `NOMINATIM_BASE_URL` | `https://nominatim.openstreetmap.org` | No | Nominatim server |
| `PSGC_BASE_URL` | `https://psgc.gitlab.io/api` | No | PSGC API server |
| `CORS_ORIGINS` | blank | No | Comma-separated other sites allowed to call the API |
| `LOG_TO_FILE` | `true` | No | Write `logs/access.log` and `logs/audit.log` |
| `INITIAL_CAPTAIN_USERNAME`, `INITIAL_CAPTAIN_NAME`, `INITIAL_CAPTAIN_PASSWORD` | `kapitan`, `Juan Dela Cruz`, a strong password | Real use only | With `AUTO_SEED=false` and an empty database, the server creates the 7 puroks and this one captain account on first start |
| `BACKUPS` | `true` | No | Daily automatic database backup (`false` turns it off) |
| `BACKUP_DIR`, `BACKUP_KEEP` | blank, `30` | No | Where backups go (default: `backups/` next to the database) and how many to keep |
| `UPLOADS_DIR` | blank | No | Where attachments and ID photos are stored (default: `uploads/` next to the database) |
| `MAILJET_API_KEY`, `MAILJET_SECRET_KEY` | from Mailjet, API key management | No (email updates are off without them) | Automatic email updates |
| `MAIL_FROM_EMAIL`, `MAIL_FROM_NAME` | a sender validated in Mailjet, `Barangay Bolasi` | With Mailjet | Who the email comes from |

## 11. Database setup and sample data

Schema: [`src/db/schema.sql`](src/db/schema.sql). Created automatically on startup.

```
puroks 1──* users                users 1──* incidents (recorded_by)
puroks 1──* incidents            incidents 1──* incident_parties
patrol_shifts 1──* patrol_members *──1 users
patrol_shifts 1──* patrol_entries *──1 puroks
patrol_shifts 1──* incidents (patrol_shift_id, optional)
incidents 1──* incident_status_history *──1 users (changed_by)
users 1──* audit_logs
```

Load or reset sample data:

```bash
npm run seed
```

All names, phone numbers and emails are **made up** (`@bolasi.example`, `0917555xxxx`). Every password is stored as a salted **scrypt** hash. Sample records are generated relative to today's date, so the current month always has data.

**Sample users per role**

| Role | Sample accounts | Usernames |
|---|---|---|
| Barangay Captain (Punong Barangay) | 1 | `captain01` |
| Barangay Secretary | 20 (all active) | `secretary01` to `secretary20` |
| Barangay Tanod | 24 (20 active, 3 pending approval, 1 disabled) | `tanod01` to `tanod24` |

**Records per main table** (after `npm run seed`)

| Table | Records |
|---|---|
| users | 45 |
| incidents | 72 |
| incident_parties | about 170 |
| incident_status_history | about 180 |
| patrol_shifts | about 90 |
| patrol_members | about 230 |
| patrol_entries | about 250 |
| audit_logs | about 210 |
| puroks (lookup table) | 7 |

**Test login accounts for the panel** (password for all: `Bolasi@2026`)

| Username | Role | Notes |
|---|---|---|
| `captain01` | Captain | Can approve users, endorse, dismiss, delete |
| `secretary01` | Secretary | Mediation, settlement, reports |
| `tanod01` | Tanod | Files entries, patrols |
| `tanod02` | Tanod | Member of today's sample patrol |
| `tanod21` | Tanod (pending) | Shows the "waiting for approval" message |
| `tanod24` | Tanod (disabled) | Shows the "account disabled" message |

**Live user test (presentation):** register at `/register` → log in as `captain01` → Users and approvals → Approve → log out → log in as the new user → New blotter entry.

## 12. Testing

```bash
npm test                       # all tests
npm test > docs/test-results.txt
npm run test:slop              # engineered vs. AI slop comparison
```

**211 tests, all passing** (see [`docs/test-results.txt`](docs/test-results.txt)). Add a screenshot of `npm test` from your own PC as `docs/screenshots/10-npm-test.png`.

| Test file | What it covers |
|---|---|
| `test/incidentRules.test.js` | Case status workflow per role, edit rights, future-date rule, parties, map pin bounds (positive, negative and boundary cases) |
| `test/patrolRules.test.js` | Shift windows across midnight, overlap, buddy system (2 to 8 tanods), start/complete/cancel rules, log time window, patrol hours |
| `test/reportRules.test.js` | Monthly totals, settlement rate, groupings, busiest day and time, empty month, invalid month |
| `test/dates.test.js`, `test/validate.test.js`, `test/codes-csv-cache.test.js` | Date math, the validator, blotter and shift codes, CSV escaping and formula injection, cache expiry |
| `test/password-token.test.js` | **Resolved and rejected Promises** for scrypt hashing, password policy, signed and forged session tokens |
| `test/psgc.test.js` | PSGC with **mocked `fetch`**: live answer, cache, offline fallback, 503, timeout, invalid code, `fs.readFile` callback |
| `test/geocode.test.js` | Nominatim with **mocked `fetch`**: mapping, User-Agent, cache, 429, timeout, 1-request-per-second throttle |
| `test/api.auth.test.js` | Login (200/400/401/403), register (201/400/409, role cannot be self-assigned), logout ends the session on the server, change password, lockout after 5 wrong passwords, disabled accounts, forged cookie |
| `test/api.incidents.test.js` | Search and filters, 404/400 ids, create 201, validation 400, 415, edit 200/403, status workflow, void instead of delete (405 on DELETE, captain only, reason required), Lupon hearings, settlement and repudiation, certified copy PDF, attachments (real image vs. fake file), privacy masking for tanods, person lookup |
| `test/api.residents.test.js` | Resident records, duplicate check (409), masked ID numbers for tanods, ID photo (real image vs. fake file), verify/reject rules, case on hold until the ID is verified, picker on the blotter form |
| `test/api.notifications.test.js` | Email through a **fake local Mailjet server**: only to people who agreed, never the narrative, failures logged without undoing the update, ready-made blotter update, Send email now, consent date, hearing reminder sent once, respondents with their own wording and no ID notices, a record for a respondent, adding an email from the entry, the Emails sent list (office only) |
| `test/api.patrols.test.js` | Scheduling 201/400/403/409, full lifecycle, entry time rule, delete permissions |
| `test/api.users-reports.test.js` | Captain-only users API, 1 captain and 20+ secretaries and tanods, reports JSON/CSV/PDF, mocked geo search 200 and 502, helmet headers |
| `test/api.fetch.test.js` | Starts the app on a free port and calls it with the built-in `fetch` (200, 400, 404) |

Each test file runs in its own process with an in-memory database, so tests never touch `data/tanod.db` or the internet.

## 13. Deployment

**Platform:** Render free web service (`render.yaml`, no cost), live at https://bolasi-tanod-blotter.onrender.com and redeployed automatically on every merge to `main`.

1. Push the repository to GitHub.
2. On https://render.com: **New → Blueprint**, pick the repository. `render.yaml` creates the service (start command `npm start`, health check `/api/health`, a generated `SESSION_SECRET`).
   Or **New → Web Service** manually: runtime Node, build command `npm install`, start command `npm start`, then add the variables from section 10.
3. Set `NOMINATIM_USER_AGENT` to include your real contact email.
4. After the first deploy, open the live URL, log in as `captain01`, and test the main workflow, the map search and the PSGC picker.
5. Put the live URL at the top of this README, in the repository's About box, and in the Remarks column of the sign-up sheet.

**Free-tier limits we planned for**

- The service **sleeps after 15 minutes** without traffic and takes about a minute to wake. Open the URL a few minutes before presenting.
- **No permanent disk:** the SQLite file is reset on every redeploy or restart. `AUTO_SEED=true` refills it with sample data, so the panel always finds the sample accounts. Records, uploads and backups you add during the demo disappear after a restart.
- 750 instance hours per month on the free plan.
- **Hearing reminders** are checked every 15 minutes while the service is awake. On the free plan it may be asleep at that time; on a paid instance it never sleeps.

**Later, for real use by the barangay** (not set up, because it costs money): the data must live on a disk that survives restarts, for example a Render paid instance with a persistent disk, with `DB_PATH` on that disk, `AUTO_SEED=false`, `DEMO_MODE=false`, and `INITIAL_CAPTAIN_USERNAME` / `INITIAL_CAPTAIN_NAME` / `INITIAL_CAPTAIN_PASSWORD` for the first captain (or `npm run setup`). The system already supports all of this; only the hosting changes.

## 14. AI Slop vs. engineered comparison

- Unreviewed AI version: [`ai-slop/`](ai-slop/) (one prompt, accepted as is, **never deployed**)
- Compare page in the system: **`/compare`** (screenshots side by side, desktop and phone)
- Same 9 feature checks on both apps: `npm run test:slop` → engineered **9/9 pass**, slop **0/9 pass** ([`docs/slop-test-results.txt`](docs/slop-test-results.txt))

| Before (AI slop) | After (engineered) |
|---|---|
| ![Slop main](public/img/compare/slop-main-desktop.jpg) | ![Engineered main](public/img/compare/eng-main-desktop.jpg) |
| ![Slop form](public/img/compare/slop-form-desktop.jpg) | ![Engineered form](public/img/compare/eng-form-desktop.jpg) |

| Area | AI slop | Engineered |
|---|---|---|
| Code structure | One `server.js` with routes, SQL and seed mixed | routes → controllers → services → db, middleware, validators, utils |
| Readability | Single-letter variables, no comments, inline `onclick` | Named rule functions, comments explaining why |
| Validation | None (empty titles, future dates, no complainant all saved) | Schema validation on every POST/PUT/PATCH, field messages in the page |
| Error handling | Always HTTP 200; stack traces sent to the browser | Error classes, one error middleware, correct status codes, `{ "error" }` JSON |
| Security | Hard-coded secrets, plain-text passwords, SQL injection, no auth, XSS | scrypt hashes, signed httpOnly cookie, role checks, prepared statements, helmet CSP, escaping, rate limit |
| Accessibility | Placeholder-only inputs, low contrast on purple | Labels, skip link, focus outlines, `aria-live`, AA contrast, keyboard friendly |
| Responsiveness | Fixed 900 px sections, sideways scrolling | Mobile-first, drawer menu, tables become cards |
| Performance | Loads all rows, page reload after every save | Paging, SQL indexes, cached outside APIs, debounced search |
| Tests | None | 176 `node:test` + Supertest tests |
| Documentation | None | This README, endpoint table, architecture page |

## 15. AI usage disclosure

| Tool | Used for |
|---|---|
| Claude (Anthropic) | Generating the first version of the code, tests and documentation from the ELEC3 requirements, and generating the deliberately unreviewed `ai-slop/` version from one short prompt |

Every member reviewed, ran and tested the code, and can explain each part in their own words (section 14 of the guide). The AI slop version is kept only for comparison and is not deployed.

## 16. Contributors

| Name | GitHub username | Role | Owns and presents |
|---|---|---|---|
| Patricia Capinpin (leader) | [`@kainomer`](https://github.com/kainomer) | Member 1: Backend and data | SQLite schema and seed data, users, login, sessions and roles, blotter entries and the case status workflow, Lupon hearings and settlements, REST API and validation, security (helmet, rate limit, lockout), GitHub repository and Render deployment |
| Lorren De Guzman Rabe | [`@lorrenrabe`](https://github.com/lorrenrabe) | Member 2: Patrols, reports, external APIs, tests | Patrol schedules and logs, monthly reports and exports (PDF, Word, Excel, CSV), case documents, PSGC and Nominatim services with cache and timeouts, the unit and API tests |
| Egie Boy Paragas Dela Cruz | [`@egie264394-dev`](https://github.com/egie264394-dev) | Member 3: Frontend and docs | Pages and UI (dashboard, map, forms, phone layout, light and dark mode), ALISTO logo and animations, architecture page, AI slop comparison, screenshots, README |

Every member reviews and merges pull requests from their own account, and everyone can explain every part of the system.

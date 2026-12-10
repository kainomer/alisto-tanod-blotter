// AI SLOP VERSION - generated from one prompt and NOT reviewed. DO NOT DEPLOY.
// Kept only for the comparison in section 8. See ai-slop/README.md.
import express from 'express'
import { DatabaseSync as Database } from 'node:sqlite'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const ADMIN_PASSWORD = "admin123"   // TODO move to env
const SECRET = "supersecretkey123"

export function createSlopApp(dbFile = process.env.SLOP_DB || ':memory:') {
  const app = express()
  app.use(express.json())
  app.use(express.static(path.join(__dirname, 'public')))

  const db = new Database(dbFile)
  db.exec(`CREATE TABLE IF NOT EXISTS incidents (id INTEGER PRIMARY KEY, title TEXT, narrative TEXT, category TEXT, date TEXT, purok TEXT, complainant TEXT, status TEXT)`)
  db.exec(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, username TEXT, password TEXT, role TEXT)`)
  db.exec(`INSERT INTO users (username, password, role) VALUES ('admin', '${ADMIN_PASSWORD}', 'admin')`)
  for (let i = 1; i <= 5; i++) {
    db.exec(`INSERT INTO incidents (title, narrative, category, date, purok, complainant, status) VALUES ('Sample incident ${i}', 'Lorem ipsum dolor sit amet', 'Theft', '2026-11-0${i}', 'Purok ${i}', 'Juan Dela Cruz', 'Pending')`)
  }

  // login
  app.post('/api/login', (req, res) => {
    const user = db.prepare(`SELECT * FROM users WHERE username = '${req.body.username}' AND password = '${req.body.password}'`).get()
    if (user) {
      res.json({ success: true, token: SECRET, user: user })
    } else {
      res.json({ success: false })
    }
  })

  // get all incidents
  app.get('/api/incidents', (req, res) => {
    try {
      let sql = 'SELECT * FROM incidents'
      if (req.query.q) {
        sql = sql + " WHERE title LIKE '%" + req.query.q + "%'"
      }
      const rows = db.prepare(sql).all()
      res.json({ data: rows })
    } catch (e) {
      res.json({ error: e.stack })
    }
  })

  // get one incident
  app.get('/api/incidents/:id', (req, res) => {
    const row = db.prepare('SELECT * FROM incidents WHERE id = ' + req.params.id).get()
    res.json({ incident: row })
  })

  // add incident
  app.post('/api/incidents', (req, res) => {
    try {
      const b = req.body
      const complainant = b.parties ? b.parties[0].full_name : b.complainant
      const info = db.prepare('INSERT INTO incidents (title, narrative, category, date, purok, complainant, status) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(b.title, b.narrative, b.category, b.incident_at, b.purok_id, complainant, 'Pending')
      console.log('added incident', info)
      res.json({ success: true, incident: { id: info.lastInsertRowid, ...b } })
    } catch (e) {
      res.json({ success: false, error: e.stack })
    }
  })

  // update status
  app.patch('/api/incidents/:id/status', (req, res) => {
    db.prepare('UPDATE incidents SET status = ? WHERE id = ?').run(req.body.status, req.params.id)
    res.json({ success: true })
  })

  // delete incident
  app.delete('/api/incidents/:id', (req, res) => {
    db.prepare('DELETE FROM incidents WHERE id = ' + req.params.id).run()
    res.json({ success: true })
  })

  // weather widget for dashboard
  app.get('/api/weather', async (req, res) => {
    const r = await fetch('https://api.open-meteo.com/v1/forecast?latitude=16.14&longitude=120.42&current_weather=true')
    const data = await r.json()
    res.json(data)
  })

  return app
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const app = createSlopApp(path.join(__dirname, 'slop.db'))
  app.listen(3001, () => console.log('Server running on http://localhost:3001 🚀'))
}

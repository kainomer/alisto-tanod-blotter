// Entry point: prepares folders and the database, seeds sample data if the
// database is empty, then starts the HTTP server on process.env.PORT.
import fs from 'node:fs';
import path from 'node:path';
import { createApp } from './app.js';
import { config, ROOT } from './config.js';
import { closeDb, getDb, isEmpty } from './db/index.js';
import { seedDatabase } from './db/seed.js';
import { setupRealDatabase } from './db/setup.js';
import { scheduleDailyBackups } from './services/backupService.js';
import { scheduleHearingReminders } from './services/notificationService.js';

async function main() {
  for (const dir of ['logs', 'exports', 'data']) fs.mkdirSync(path.join(ROOT, dir), { recursive: true });

  if (!config.sessionSecret) {
    console.warn('[warn] SESSION_SECRET is not set. Using a temporary secret; everyone is logged out when the server restarts.');
  }

  getDb();
  if (isEmpty()) {
    if (config.autoSeed) {
      console.log('[startup] Database is empty. Loading sample data...');
      await seedDatabase();
    } else if (process.env.INITIAL_CAPTAIN_USERNAME && process.env.INITIAL_CAPTAIN_PASSWORD) {
      await setupRealDatabase({
        username: process.env.INITIAL_CAPTAIN_USERNAME.trim(),
        name: process.env.INITIAL_CAPTAIN_NAME?.trim() || 'Punong Barangay',
        password: process.env.INITIAL_CAPTAIN_PASSWORD,
      });
    } else {
      console.log('[startup] Database is empty and AUTO_SEED=false. Run `npm run setup` (real use) or `npm run seed` (sample data).');
    }
  }
  if (config.isProduction && config.demoMode) {
    console.warn('[warn] DEMO_MODE is on in production: the login page shows the sample accounts. Set DEMO_MODE=false for real use.');
  }
  if (process.env.BACKUPS !== 'false') scheduleDailyBackups();
  scheduleHearingReminders();

  const app = createApp();
  const server = app.listen(config.port, () => {
    console.log(`[startup] Barangay Bolasi Tanod Blotter running at http://localhost:${config.port} (${config.env})`);
  });

  const shutdown = (signal) => {
    console.log(`[shutdown] ${signal} received, closing server...`);
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[startup] Failed to start:', err);
  process.exit(1);
});

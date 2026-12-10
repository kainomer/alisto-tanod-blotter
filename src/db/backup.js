// `npm run backup`: make a database backup now (same as the daily automatic one).
import { closeDb } from './index.js';
import { createBackup } from '../services/backupService.js';

try {
  const { name, size } = createBackup({ reason: 'command' });
  console.log(`[backup] Saved ${name} (${Math.round(size / 1024)} KB)`);
} catch (err) {
  console.error('[backup] Failed:', err.message);
  process.exitCode = 1;
} finally {
  closeDb();
}

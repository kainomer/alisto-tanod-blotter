// Central configuration. Values come from environment variables (.env locally,
// the platform's environment settings on Render). Read lazily through getters
// so tests can set process.env before anything touches the config.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..');

export const BARANGAY = Object.freeze({
  name: 'Bolasi',
  municipality: 'San Fabian',
  province: 'Pangasinan',
  psgcCode: '015533009',
  municipalityCode: '015533000',
  provinceCode: '015500000',
  center: Object.freeze({ lat: 16.1484, lng: 120.423 }),
  timezone: 'Asia/Manila',
});

export const config = {
  get port() {
    return Number(process.env.PORT) || 3000;
  },
  get env() {
    return process.env.NODE_ENV || 'development';
  },
  get isProduction() {
    return this.env === 'production';
  },
  get isTest() {
    return this.env === 'test';
  },
  get dbPath() {
    return process.env.DB_PATH?.trim() || path.join(ROOT, 'data', 'tanod.db');
  },
  /** Folder for uploaded photos and documents; kept next to the database so one disk holds both. */
  get uploadsDir() {
    return process.env.UPLOADS_DIR?.trim() || path.join(path.dirname(this.dbPath === ':memory:' ? path.join(ROOT, 'data', 'x') : this.dbPath), 'uploads');
  },
  /** Folder for daily database backups. */
  get backupDir() {
    return process.env.BACKUP_DIR?.trim() || path.join(path.dirname(this.dbPath === ':memory:' ? path.join(ROOT, 'data', 'x') : this.dbPath), 'backups');
  },
  /** How many daily backups to keep (older ones are removed). */
  get backupKeep() {
    return Math.max(1, Number(process.env.BACKUP_KEEP) || 30);
  },
  get sessionSecret() {
    return process.env.SESSION_SECRET?.trim() || '';
  },
  get autoSeed() {
    return process.env.AUTO_SEED !== 'false';
  },
  get demoMode() {
    return process.env.DEMO_MODE !== 'false';
  },
  get logToFile() {
    return process.env.LOG_TO_FILE !== 'false' && !this.isTest;
  },
  get nominatimBaseUrl() {
    return process.env.NOMINATIM_BASE_URL?.trim() || 'https://nominatim.openstreetmap.org';
  },
  get nominatimUserAgent() {
    return (
      process.env.NOMINATIM_USER_AGENT?.trim() ||
      'TanodBlotter/1.0 (ELEC3 class project; contact: admin@example.com)'
    );
  },
  get psgcBaseUrl() {
    return process.env.PSGC_BASE_URL?.trim() || 'https://psgc.gitlab.io/api';
  },
  /** Mailjet (automatic case-update emails). Leave the keys blank to turn email off. */
  get mailjet() {
    const apiKey = process.env.MAILJET_API_KEY?.trim() || '';
    const secretKey = process.env.MAILJET_SECRET_KEY?.trim() || '';
    const fromEmail = process.env.MAIL_FROM_EMAIL?.trim() || '';
    return {
      apiKey,
      secretKey,
      fromEmail,
      fromName: process.env.MAIL_FROM_NAME?.trim() || 'Barangay Bolasi',
      apiUrl: process.env.MAILJET_API_URL?.trim() || 'https://api.mailjet.com/v3.1/send',
      enabled: Boolean(apiKey && secretKey && fromEmail),
    };
  },
  /** Twilio (automatic case-update text messages). Leave the keys blank to turn SMS off. */
  get twilio() {
    const accountSid = process.env.TWILIO_ACCOUNT_SID?.trim() || '';
    const authToken = process.env.TWILIO_AUTH_TOKEN?.trim() || '';
    const fromNumber = process.env.TWILIO_FROM_NUMBER?.trim() || '';
    return {
      accountSid,
      authToken,
      fromNumber,
      apiBase: process.env.TWILIO_API_URL?.trim() || 'https://api.twilio.com',
      enabled: Boolean(accountSid && authToken && fromNumber),
    };
  },
  get corsOrigins() {
    return (process.env.CORS_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  },
};

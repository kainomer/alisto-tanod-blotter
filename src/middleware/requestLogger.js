// Custom request logger. Prints one line per request when the response
// finishes, and appends it to logs/access.log through a write stream
// (non-blocking: the request does not wait for the disk).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, config } from '../config.js';

let stream = null;
function logStream() {
  if (!config.logToFile) return null;
  if (!stream) {
    fs.mkdirSync(path.join(ROOT, 'logs'), { recursive: true });
    stream = fs.createWriteStream(path.join(ROOT, 'logs', 'access.log'), { flags: 'a' });
    stream.on('error', (err) => {
      console.error('[logger] access.log disabled:', err.message);
      stream = null;
    });
  }
  return stream;
}

export function requestLogger(req, res, next) {
  const started = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const user = req.user ? `${req.user.username}(${req.user.role})` : '-';
    const line = `${new Date().toISOString()} ${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms ${user}`;
    if (!config.isTest) console.log(line);
    logStream()?.write(`${line}\n`);
  });
  next();
}

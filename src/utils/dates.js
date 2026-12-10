// Date helpers. All times in this system are Philippine local time (UTC+8, no
// daylight saving) stored as 'YYYY-MM-DD HH:MM' text so they sort and compare
// correctly as strings in SQLite.

const PH_OFFSET_MS = 8 * 60 * 60 * 1000;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;
const MONTH_RE = /^(\d{4})-(\d{2})$/;

const pad = (n) => String(n).padStart(2, '0');

/** Current Philippine time as a Date whose UTC fields hold the local values. */
function phShifted(date = new Date()) {
  return new Date(date.getTime() + PH_OFFSET_MS);
}

/** 'YYYY-MM-DD HH:MM' for now (or a given Date) in Philippine time. */
export function nowPH(date = new Date()) {
  const d = phShifted(date);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

export function todayPH(date = new Date()) {
  return nowPH(date).slice(0, 10);
}

export function currentMonthPH(date = new Date()) {
  return nowPH(date).slice(0, 7);
}

export function isValidDate(value) {
  if (typeof value !== 'string') return false;
  const m = DATE_RE.exec(value);
  if (!m) return false;
  const [, y, mo, d] = m.map(Number);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

/** Normalize 'YYYY-MM-DDTHH:MM(:SS)' or 'YYYY-MM-DD HH:MM' to 'YYYY-MM-DD HH:MM', or null if invalid. */
export function normalizeDateTime(value) {
  if (typeof value !== 'string') return null;
  const m = DATETIME_RE.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi] = m;
  if (!isValidDate(`${y}-${mo}-${d}`)) return null;
  if (Number(h) > 23 || Number(mi) > 59) return null;
  return `${y}-${mo}-${d} ${h}:${mi}`;
}

export function isValidMonth(value) {
  const m = MONTH_RE.exec(value ?? '');
  return Boolean(m) && Number(m[2]) >= 1 && Number(m[2]) <= 12;
}

/** First and last day of a 'YYYY-MM' month: { from: 'YYYY-MM-01', to: 'YYYY-MM-30' }. */
export function monthRange(month) {
  if (!isValidMonth(month)) throw new RangeError(`Invalid month "${month}". Use YYYY-MM.`);
  const [y, m] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${pad(lastDay)}`, days: lastDay };
}

/** Add minutes to a 'YYYY-MM-DD HH:MM' string. */
export function addMinutes(dateTime, minutes) {
  const norm = normalizeDateTime(dateTime);
  if (!norm) throw new RangeError(`Invalid date/time "${dateTime}"`);
  const [date, time] = norm.split(' ');
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const t = new Date(Date.UTC(y, mo - 1, d, h, mi) + minutes * 60_000);
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())} ${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}`;
}

/** Minutes between two 'YYYY-MM-DD HH:MM' values (b - a). */
export function minutesBetween(a, b) {
  const toMs = (v) => {
    const norm = normalizeDateTime(v);
    if (!norm) throw new RangeError(`Invalid date/time "${v}"`);
    const [date, time] = norm.split(' ');
    const [y, mo, d] = date.split('-').map(Number);
    const [h, mi] = time.split(':').map(Number);
    return Date.UTC(y, mo - 1, d, h, mi);
  };
  return Math.round((toMs(b) - toMs(a)) / 60_000);
}

/** Previous N months ending at `month`, oldest first: ['2026-07', ..., '2026-12']. */
export function lastMonths(month, count) {
  const [y, m] = month.split('-').map(Number);
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    out.push(`${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`);
  }
  return out;
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

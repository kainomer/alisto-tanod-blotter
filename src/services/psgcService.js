// PSGC (Philippine Standard Geographic Code) lookups for the address picker.
// Source: PSA PSGC data served by https://psgc.gitlab.io/api (no key needed).
// Results are cached for a day. If the API is down, a saved copy for
// Pangasinan / San Fabian (data/psgc-fallback.json) keeps the picker working.
import fs from 'node:fs';
import path from 'node:path';
import { BARANGAY, ROOT, config } from '../config.js';
import { fetchJson } from '../utils/http.js';
import { TtlCache } from '../utils/cache.js';
import { ExternalServiceError, ValidationError } from '../utils/errors.js';

const ONE_DAY = 24 * 60 * 60 * 1000;
const cache = new TtlCache({ ttlMs: ONE_DAY, maxEntries: 200 });
const inflight = new Map(); // avoid calling the API twice for the same request
const FALLBACK_FILE = path.join(ROOT, 'data', 'psgc-fallback.json');
const CODE_RE = /^\d{9}$/;

/** Read the offline copy with the Node.js callback API fs.readFile(path, cb). */
export function loadFallback() {
  return new Promise((resolve, reject) => {
    fs.readFile(FALLBACK_FILE, 'utf8', (err, text) => {
      if (err) return reject(err);
      try {
        resolve(JSON.parse(text));
      } catch (parseErr) {
        reject(parseErr);
      }
    });
  });
}

const simplify = (rows) =>
  rows.map((r) => ({ code: r.code, name: r.name })).sort((a, b) => a.name.localeCompare(b.name));

/**
 * Cities and municipalities of a province. Written as a Promise chain with
 * .then(), .catch() and .finally() (the rest of the code uses async/await).
 */
export function getMunicipalities(provinceCode = BARANGAY.provinceCode) {
  if (!CODE_RE.test(provinceCode)) return Promise.reject(new ValidationError('Province code must be 9 digits'));
  const key = `municipalities:${provinceCode}`;
  const cached = cache.get(key);
  if (cached) return Promise.resolve({ source: 'cache', data: cached });
  if (inflight.has(key)) return inflight.get(key);

  let source = 'psgc-api';
  const request = fetchJson(`${config.psgcBaseUrl}/provinces/${provinceCode}/cities-municipalities/`, { serviceName: 'The PSGC service' })
    .then((rows) => simplify(rows))
    .catch(async (err) => {
      const fallback = await loadFallback();
      const saved = fallback.provinces?.[provinceCode]?.municipalities;
      if (!saved) throw err; // nothing saved for this province: show the friendly API error
      source = 'offline-copy';
      return saved;
    })
    .then((data) => {
      // Cache the live answer for a day; retry the API sooner when we used the offline copy.
      cache.set(key, data, source === 'psgc-api' ? ONE_DAY : 5 * 60 * 1000);
      return { source, data };
    })
    .finally(() => inflight.delete(key));

  inflight.set(key, request);
  return request;
}

/** Barangays of a city or municipality (async/await version). */
export async function getBarangays(municipalityCode = BARANGAY.municipalityCode) {
  if (!CODE_RE.test(municipalityCode)) throw new ValidationError('Municipality code must be 9 digits');
  const key = `barangays:${municipalityCode}`;
  const cached = cache.get(key);
  if (cached) return { source: 'cache', data: cached };

  try {
    const rows = await fetchJson(`${config.psgcBaseUrl}/cities-municipalities/${municipalityCode}/barangays/`, {
      serviceName: 'The PSGC service',
    });
    return { source: 'psgc-api', data: cache.set(key, simplify(rows)) };
  } catch (err) {
    const fallback = await loadFallback().catch(() => ({}));
    const saved = fallback.barangays?.[municipalityCode];
    if (saved) return { source: 'offline-copy', data: cache.set(key, saved, 5 * 60 * 1000) };
    throw err instanceof ExternalServiceError ? err : new ExternalServiceError('The barangay list is not available right now.');
  }
}

export function clearPsgcCache() {
  cache.clear();
  inflight.clear();
}

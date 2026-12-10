// Nominatim (OpenStreetMap) geocoding for incident locations.
// Usage policy: at most 1 request per second, an identifying User-Agent, and
// caching of results. https://operations.osmfoundation.org/policies/nominatim/
import { BARANGAY, config } from '../config.js';
import { fetchJson } from '../utils/http.js';
import { TtlCache } from '../utils/cache.js';
import { ValidationError } from '../utils/errors.js';

const SEVEN_DAYS = 7 * 24 * 60 * 60 * 1000;
const cache = new TtlCache({ ttlMs: SEVEN_DAYS, maxEntries: 500 });
const MIN_GAP_MS = 1100;
let lastCallAt = 0;
let queue = Promise.resolve();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait for our turn so calls are at least 1.1 seconds apart (one-per-second rule). */
export function waitForTurn() {
  const turn = queue.then(async () => {
    const wait = Math.max(0, lastCallAt + MIN_GAP_MS - Date.now());
    if (wait > 0) await sleep(wait);
    lastCallAt = Date.now();
  });
  queue = turn.catch(() => {});
  return turn;
}

function headers() {
  return { 'User-Agent': config.nominatimUserAgent, 'Accept-Language': 'en' };
}

/** Search box around San Fabian so results stay local. */
function viewbox(span = 0.08) {
  const { lat, lng } = BARANGAY.center;
  return `${lng - span},${lat + span},${lng + span},${lat - span}`;
}

/** Search a place name inside San Fabian. Returns up to 5 matches. */
export async function searchPlace(query) {
  const text = typeof query === 'string' ? query.trim() : '';
  if (text.length < 3) throw new ValidationError('Type at least 3 characters to search the map');
  if (text.length > 120) throw new ValidationError('Search text is too long');

  const key = `search:${text.toLowerCase()}`;
  const cached = cache.get(key);
  if (cached) return { source: 'cache', results: cached };

  await waitForTurn();
  const params = new URLSearchParams({
    q: `${text}, ${BARANGAY.municipality}, ${BARANGAY.province}`,
    format: 'jsonv2',
    limit: '5',
    countrycodes: 'ph',
    viewbox: viewbox(),
    bounded: '1',
  });
  const rows = await fetchJson(`${config.nominatimBaseUrl}/search?${params}`, {
    headers: headers(),
    serviceName: 'The map search service',
  });
  const results = rows.map((r) => ({
    name: r.display_name,
    lat: Number(r.lat),
    lng: Number(r.lon),
    type: r.type ?? r.category ?? 'place',
  }));
  return { source: 'nominatim', results: cache.set(key, results) };
}

/** Turn a map pin into a readable address (used when a tanod drops a pin). */
export async function reverseGeocode(lat, lng) {
  const key = `reverse:${lat.toFixed(5)},${lng.toFixed(5)}`;
  const cached = cache.get(key);
  if (cached) return { source: 'cache', result: cached };

  await waitForTurn();
  const params = new URLSearchParams({ lat: String(lat), lon: String(lng), format: 'jsonv2', zoom: '18' });
  const row = await fetchJson(`${config.nominatimBaseUrl}/reverse?${params}`, {
    headers: headers(),
    serviceName: 'The map search service',
  });
  const result = row?.display_name ? { name: row.display_name, lat: Number(row.lat), lng: Number(row.lon) } : null;
  return { source: 'nominatim', result: cache.set(key, result) };
}

export function clearGeocodeCache() {
  cache.clear();
  lastCallAt = 0;
}

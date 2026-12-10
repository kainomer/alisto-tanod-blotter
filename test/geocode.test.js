// External API: Nominatim geocoding, with fetch mocked.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearGeocodeCache, reverseGeocode, searchPlace } from '../src/services/geocodeService.js';
import { ExternalServiceError, ValidationError } from '../src/utils/errors.js';

const ok = (body) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => clearGeocodeCache());
afterEach(() => mock.restoreAll());

describe('searchPlace', () => {
  test('maps Nominatim results and sends the required User-Agent', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      ok([{ display_name: 'Bolasi Elementary School, San Fabian', lat: '16.1501', lon: '120.4255', type: 'school' }]),
    );
    const { source, results } = await searchPlace('Bolasi Elementary');
    assert.equal(source, 'nominatim');
    assert.deepEqual(results[0], { name: 'Bolasi Elementary School, San Fabian', lat: 16.1501, lng: 120.4255, type: 'school' });
    const [url, options] = fetchMock.mock.calls[0].arguments;
    assert.match(url, /bounded=1/);
    assert.match(url, /countrycodes=ph/);
    assert.match(options.headers['User-Agent'], /TanodBlotter/);
    assert.ok(options.signal, 'a timeout signal is set');
  });

  test('second identical search comes from the cache (stays within free limits)', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => ok([]));
    await searchPlace('chapel');
    const again = await searchPlace('Chapel');
    assert.equal(again.source, 'cache');
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test('rejects when Nominatim rate-limits us (429)', async () => {
    mock.method(globalThis, 'fetch', async () => new Response('slow down', { status: 429 }));
    await assert.rejects(searchPlace('waiting shed'), (err) => err instanceof ExternalServiceError && /busy/.test(err.message));
  });

  test('rejects with a friendly message on timeout', async () => {
    mock.method(globalThis, 'fetch', async () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    await assert.rejects(searchPlace('fish landing'), /took too long/);
  });

  test('boundary: 2 characters are rejected before any request, 3 are allowed', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => ok([]));
    await assert.rejects(searchPlace('ab'), ValidationError);
    assert.equal(fetchMock.mock.callCount(), 0);
    await searchPlace('abc');
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test('waits at least 1 second between calls (Nominatim usage policy)', async () => {
    const times = [];
    mock.method(globalThis, 'fetch', async () => {
      times.push(Date.now());
      return ok([]);
    });
    await Promise.all([searchPlace('basketball court'), searchPlace('barangay hall')]);
    assert.equal(times.length, 2);
    assert.ok(times[1] - times[0] >= 1000, `gap was ${times[1] - times[0]} ms`);
  });
});

describe('reverseGeocode', () => {
  test('turns a pin into an address', async () => {
    mock.method(globalThis, 'fetch', async () => ok({ display_name: 'Purok 3, Bolasi, San Fabian', lat: '16.15', lon: '120.42' }));
    const { result } = await reverseGeocode(16.15, 120.42);
    assert.equal(result.name, 'Purok 3, Bolasi, San Fabian');
  });
});

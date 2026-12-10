// External API: PSGC. Every test replaces fetch with a mock, so no internet is needed.
import { afterEach, beforeEach, describe, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { clearPsgcCache, getBarangays, getMunicipalities, loadFallback } from '../src/services/psgcService.js';
import { ExternalServiceError, ValidationError } from '../src/utils/errors.js';

const jsonResponse = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

beforeEach(() => clearPsgcCache());
afterEach(() => mock.restoreAll());

describe('getMunicipalities (Promise chain .then/.catch/.finally)', () => {
  test('resolves with sorted towns from the live API, then serves the cache', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () =>
      jsonResponse([{ code: '015533000', name: 'San Fabian', isCity: false }, { code: '015518000', name: 'City of Dagupan' }]),
    );
    const first = await getMunicipalities('015500000');
    assert.equal(first.source, 'psgc-api');
    assert.deepEqual(first.data.map((m) => m.name), ['City of Dagupan', 'San Fabian']);
    assert.match(fetchMock.mock.calls[0].arguments[0], /provinces\/015500000\/cities-municipalities/);

    const second = await getMunicipalities('015500000');
    assert.equal(second.source, 'cache');
    assert.equal(fetchMock.mock.callCount(), 1);
  });

  test('falls back to the saved Pangasinan list when the API is down', async () => {
    mock.method(globalThis, 'fetch', async () => {
      throw new TypeError('fetch failed');
    });
    const result = await getMunicipalities('015500000');
    assert.equal(result.source, 'offline-copy');
    assert.equal(result.data.length, 48);
  });

  test('rejects with a friendly 502 for a province with no saved copy', async () => {
    mock.method(globalThis, 'fetch', async () => jsonResponse({ message: 'down' }, 503));
    await assert.rejects(getMunicipalities('012800000'), (err) => err instanceof ExternalServiceError && err.status === 502 && /PSGC/.test(err.message));
  });

  test('rejects an invalid code without calling the API', async () => {
    const fetchMock = mock.method(globalThis, 'fetch', async () => jsonResponse([]));
    await assert.rejects(getMunicipalities('123'), ValidationError);
    assert.equal(fetchMock.mock.callCount(), 0);
  });
});

describe('getBarangays (async/await)', () => {
  test('returns barangays of San Fabian including Bolasi', async () => {
    mock.method(globalThis, 'fetch', async () => jsonResponse([{ code: '015533009', name: 'Bolasi' }, { code: '015533002', name: 'Angio' }]));
    const { data } = await getBarangays('015533000');
    assert.deepEqual(data, [{ code: '015533002', name: 'Angio' }, { code: '015533009', name: 'Bolasi' }]);
  });
  test('times out gracefully and uses the offline copy', async () => {
    mock.method(globalThis, 'fetch', async () => {
      throw new DOMException('The operation timed out.', 'TimeoutError');
    });
    const { source, data } = await getBarangays('015533000');
    assert.equal(source, 'offline-copy');
    assert.ok(data.some((b) => b.name === 'Bolasi'));
  });
});

describe('loadFallback (fs.readFile callback API)', () => {
  test('reads the saved PSGC file', async () => {
    const saved = await loadFallback();
    assert.equal(saved.barangays['015533000'].length, 34);
  });
});

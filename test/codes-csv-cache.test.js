import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { blotterNumber, randomSuffix, shiftCode } from '../src/utils/codes.js';
import { csvCell, toCsv } from '../src/utils/csv.js';
import { TtlCache } from '../src/utils/cache.js';

describe('reference numbers (crypto)', () => {
  test('blotter number format', () => assert.equal(blotterNumber(2026, 42, '7F3A'), 'BLT-2026-0042-7F3A'));
  test('random suffix is 4 uppercase hex characters', () => assert.match(randomSuffix(), /^[0-9A-F]{4}$/));
  test('boundary: sequence must start at 1', () => {
    assert.equal(blotterNumber(2026, 1, 'AAAA'), 'BLT-2026-0001-AAAA');
    assert.throws(() => blotterNumber(2026, 0), /start at 1/);
  });
  test('shift code uses D/N/G', () => {
    assert.equal(shiftCode('2026-12-05', 'graveyard', 'A1B2'), 'PTL-20261205-G-A1B2');
    assert.throws(() => shiftCode('2026-12-05', 'lunch'), RangeError);
  });
});

describe('CSV export', () => {
  test('escapes commas, quotes and new lines', () => {
    assert.equal(csvCell('a,b'), '"a,b"');
    assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
    assert.equal(csvCell(null), '');
  });
  test('blocks spreadsheet formula injection', () => {
    assert.equal(csvCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
    assert.equal(csvCell('@cmd'), "'@cmd");
  });
  test('builds header and rows', () => {
    const csv = toCsv([{ a: 1, b: 'x' }], [{ key: 'a', header: 'A' }, { key: 'b', header: 'B' }]);
    assert.equal(csv, 'A,B\r\n1,x\r\n');
  });
  test('boundary: no rows gives only the header', () => {
    assert.equal(toCsv([], [{ key: 'a', header: 'A' }]), 'A\r\n');
  });
});

describe('TtlCache', () => {
  test('stores and returns values', () => {
    const cache = new TtlCache();
    cache.set('k', [1, 2]);
    assert.deepEqual(cache.get('k'), [1, 2]);
  });
  test('expired values are gone', () => {
    const cache = new TtlCache();
    cache.set('k', 1, -1);
    assert.equal(cache.get('k'), undefined);
  });
  test('boundary: the oldest entry is dropped when full', () => {
    const cache = new TtlCache({ maxEntries: 2 });
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    assert.equal(cache.has('a'), false);
    assert.equal(cache.size, 2);
  });
});

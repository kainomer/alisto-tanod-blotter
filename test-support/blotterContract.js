// The same feature checks ("file a blotter entry"), written once and run against
// both the engineered system and the AI slop version (npm run test:slop).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

/**
 * @param {string} name label shown in the test output
 * @param {() => object} anonymous supertest client with no login
 * @param {() => object} tanod supertest client logged in as a tanod
 * @param {object} validBody a correct blotter entry body
 */
export function runBlotterContract({ name, anonymous, tanod, validBody }) {
  describe(`${name}: filing a blotter entry`, () => {
    test('1. security: rejects a request from someone who is not logged in (401)', async () => {
      const res = await anonymous().post('/api/incidents').send(validBody);
      assert.equal(res.status, 401);
    });
    test('2. creates a valid entry with status 201 and a blotter number', async () => {
      const res = await tanod().post('/api/incidents').send(validBody);
      assert.equal(res.status, 201);
      assert.match(res.body.incident?.blotter_no ?? '', /^BLT-/);
    });
    test('3. validation: empty narrative is rejected with 400 and an error message', async () => {
      const res = await tanod().post('/api/incidents').send({ ...validBody, narrative: '' });
      assert.equal(res.status, 400);
      assert.equal(typeof res.body.error, 'string');
    });
    test('4. validation: an incident date in the future is rejected (400)', async () => {
      const res = await tanod().post('/api/incidents').send({ ...validBody, incident_at: '2099-01-01 10:00' });
      assert.equal(res.status, 400);
    });
    test('5. validation: an entry without a complainant is rejected (400)', async () => {
      const res = await tanod().post('/api/incidents').send({ ...validBody, parties: [{ party_role: 'witness', full_name: 'Ana Reyes' }] });
      assert.equal(res.status, 400);
    });
    test('6. a record that does not exist returns 404 with a JSON error', async () => {
      const res = await tanod().get('/api/incidents/99999');
      assert.equal(res.status, 404);
      assert.equal(typeof res.body.error, 'string');
    });
    test('7. security: SQL injection in the search box does not dump or break the table', async () => {
      const res = await tanod().get('/api/incidents').query({ q: "%' OR '1'='1' --" });
      assert.equal(res.status, 200);
      assert.equal(res.body.data.length, 0);
    });
    test('8. a tanod cannot delete blotter entries (refused, and the entry is still there)', async () => {
      // A blotter is a legal record: entries are voided with a reason, never deleted. Refusing
      // with 403 (not allowed for this role) or 405 (no one can delete) are both correct.
      const res = await tanod().delete('/api/incidents/1');
      assert.ok([403, 405].includes(res.status), `expected 403 or 405, got ${res.status}`);
      const still = await tanod().get('/api/incidents/1');
      assert.equal(still.status, 200);
    });
    test('9. errors never leak stack traces to the browser', async () => {
      const res = await tanod().get('/api/incidents').query({ q: "'" });
      assert.doesNotMatch(JSON.stringify(res.body), /at .*\.js:\d+/);
    });
  });
}

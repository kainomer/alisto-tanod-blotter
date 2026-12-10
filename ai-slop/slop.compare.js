// Runs the same "file a blotter entry" checks against the engineered app and the
// AI slop app. Expected result: engineered passes all 9, slop fails most.
//   npm run test:slop   (not part of npm test, because the slop version is supposed to fail)
import { setupApp, loginAs, request, validIncident } from '../test-support/harness.js';
import { before } from 'node:test';
import { runBlotterContract } from '../test-support/blotterContract.js';
import { createSlopApp } from './server.js';

let realApp;
let realTanod;
const slopApp = createSlopApp(':memory:');

before(async () => {
  realApp = await setupApp();
  realTanod = await loginAs(realApp, 'tanod01');
});

runBlotterContract({
  name: 'ENGINEERED',
  anonymous: () => request(realApp),
  tanod: () => realTanod,
  validBody: validIncident(),
});

runBlotterContract({
  name: 'AI SLOP',
  anonymous: () => request(slopApp),
  tanod: () => request(slopApp), // the slop version has no login at all
  validBody: validIncident(),
});

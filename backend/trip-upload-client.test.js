const test = require('node:test');
const assert = require('node:assert/strict');
const { endTripOnServer } = require('../DriverSafetyApp/src/lib/tripApi');

const samples = [{ timestamp: '2026-11-28T10:00:00.000Z', lat: 43, lng: -80, speed: 40, accel: 1 }];

test('upload retries the same trip and samples after a lost response (AB#114)', async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, body: options.body });
    assert.equal(options.method, 'POST');
    assert.equal(options.headers.Authorization, 'Bearer session');
    assert.deepEqual(JSON.parse(options.body), { samples });
    if (requests.length === 1) throw new Error('Response lost');
    return { status: 200, async json() { return { trip: { tripId: 11, status: 'Completed', savedSamples: 0 } }; } };
  };
  assert.equal((await endTripOnServer('http://test', 'session', 11, samples)).ok, false);
  assert.deepEqual(await endTripOnServer('http://test', 'session', 11, samples), { ok: true, status: 'Completed' });
  assert.deepEqual(requests[0], requests[1]);
  assert.equal(requests[0].url, 'http://test/api/trips/11/end');
});

test('upload preserves failures and requires a matching terminal trip response (AB#114)', async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  for (const [status, body] of [
    [400, { error: 'Sample 1 is not valid.' }],
    [401, { error: 'Unauthorized' }],
    [503, { error: 'Try later.' }],
    [200, null],
    [200, { trip: {} }],
    [200, { trip: { tripId: 11, status: 'InProgress' } }],
    [200, { trip: { tripId: 12, status: 'Completed' } }],
  ]) {
    globalThis.fetch = async () => ({ status, async json() { return body; } });
    const result = await endTripOnServer('http://test', 'session', 11, samples);
    assert.equal(result.ok, false);
    assert.equal(typeof result.message, 'string');
    if (status === 400 || status === 503) assert.equal(result.message, body.error);
    if (status === 401) assert.match(result.message, /log in again/);
  }
  globalThis.fetch = async () => ({ status: 200, async json() { return { trip: { tripId: 11, status: 'Cancelled' } }; } });
  assert.deepEqual(await endTripOnServer('http://test', 'session', 11, []), { ok: true, status: 'Cancelled' });
});

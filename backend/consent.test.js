const test = require('node:test');
const assert = require('node:assert/strict');
const { recordConsent, getLatestConsent } = require('./consent');

// Fake pool: returns the queued results in order and records every query.
function fakePool(results) {
  const calls = [];
  return {
    calls,
    async execute(sql, params) {
      calls.push({ sql, params });
      return [results.shift()];
    },
  };
}

test('saves an Allow decision for a Driver', async () => {
  const pool = fakePool([[{ user_id: 7, role: 'Driver' }], { insertId: 3 }]);
  const saved = await recordConsent(pool, { driverId: 7, consentType: 'location', consentGiven: true });
  assert.deepEqual(saved, { consentId: 3, driverId: 7, consentType: 'location', consentGiven: true });
  assert.deepEqual(pool.calls[1].params, [7, 'location', 1]);
});

test('saves a Decline decision as 0', async () => {
  const pool = fakePool([[{ user_id: 7, role: 'Driver' }], { insertId: 4 }]);
  await recordConsent(pool, { driverId: 7, consentType: 'location', consentGiven: false });
  assert.deepEqual(pool.calls[1].params, [7, 'location', 0]);
});

test('rejects invalid input before touching the database', async () => {
  for (const body of [
    {},
    { driverId: 0, consentType: 'location', consentGiven: true },
    { driverId: 7, consentType: 'camera', consentGiven: true },
    { driverId: 7, consentType: 'location', consentGiven: 'yes' },
  ]) {
    const pool = fakePool([]);
    await assert.rejects(recordConsent(pool, body), { status: 400 });
    assert.equal(pool.calls.length, 0);
  }
});

test('rejects unknown users and non-Drivers', async () => {
  await assert.rejects(
    recordConsent(fakePool([[]]), { driverId: 9, consentType: 'location', consentGiven: true }),
    { status: 404 }
  );
  await assert.rejects(
    recordConsent(fakePool([[{ user_id: 9, role: 'Parent' }]]), { driverId: 9, consentType: 'location', consentGiven: true }),
    { status: 422 }
  );
});

test('latest consent is null when the Driver never answered', async () => {
  assert.equal(await getLatestConsent(fakePool([[]]), 7, 'location'), null);
});

test('latest consent returns the most recent decision', async () => {
  const recordedAt = new Date('2026-11-11T22:00:00Z');
  const latest = await getLatestConsent(
    fakePool([[{ consent_id: 5, consent_given: 0, recorded_at: recordedAt }]]), 7, 'location'
  );
  assert.deepEqual(latest, { consentId: 5, consentGiven: false, recordedAt });
});

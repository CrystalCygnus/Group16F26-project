const test = require('node:test');
const assert = require('node:assert/strict');
const { startTrip } = require('./trips');

// Fake pool with one connection: returns the queued results in order and records every call.
function fakePool(results) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
    destroy() {},
    async execute(sql, params) {
      calls.push({ sql, params });
      return [results.shift()];
    },
  };
  return { calls, async getConnection() { return connection; } };
}

const START = new Date('2026-11-13T23:50:00.123Z');

test('creates an InProgress trip on the active link and returns its ID', async () => {
  const pool = fakePool([[{ user_id: 7, role: 'Driver' }], [{ link_id: 4, vehicle_id: 2 }], { insertId: 11 }]);
  const trip = await startTrip(pool, 7, () => START);
  assert.deepEqual(trip, {
    tripId: 11, linkId: 4, vehicleId: 2, status: 'InProgress', startTime: '2026-11-13T23:50:00.123Z',
  });
  const insert = pool.calls.find((c) => c.sql && c.sql.startsWith('INSERT INTO trips'));
  assert.deepEqual(insert.params, [4, START]);
  assert.match(insert.sql, /'InProgress'/);
  assert.ok(pool.calls.includes('commit'));
  assert.equal(pool.calls.at(-1), 'release');
});

test('refuses to start without an active vehicle link', async () => {
  const pool = fakePool([[{ user_id: 7, role: 'Driver' }], []]);
  await assert.rejects(startTrip(pool, 7), { status: 409 });
  assert.ok(pool.calls.includes('rollback'));
  assert.ok(!pool.calls.some((c) => c.sql && c.sql.startsWith('INSERT')));
});

test('rejects unknown users and non-Drivers', async () => {
  await assert.rejects(startTrip(fakePool([[]]), 9), { status: 404 });
  await assert.rejects(startTrip(fakePool([[{ user_id: 9, role: 'Parent' }]]), 9), { status: 422 });
});

test('rejects an invalid driverId before touching the database', async () => {
  for (const id of [0, -1, 1.5, '7', undefined]) {
    const pool = fakePool([]);
    await assert.rejects(startTrip(pool, id), { status: 400 });
    assert.equal(pool.calls.length, 0);
  }
});

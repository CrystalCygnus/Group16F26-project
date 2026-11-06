const test = require('node:test');
const assert = require('node:assert/strict');
const { unlinkVehicle, withActiveVehicleLink } = require('./vehicle-links');

const activeLink = { link_id: 7, driver_id: 1, vehicle_id: 10, unlinked_at: null };

function fixture(results, failures = {}) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      const result = results.shift();
      if (result instanceof Error) throw result;
      assert.notEqual(result, undefined, 'Unexpected database call');
      return [result];
    },
    async commit() { calls.push('commit'); if (failures.commit) throw failures.commit; },
    async rollback() { calls.push('rollback'); if (failures.rollback) throw failures.rollback; },
    destroy() { calls.push('destroy'); },
    release() { calls.push('release'); },
  };
  return { pool: { async getConnection() { return connection; } }, calls };
}

test('unlink preserves the association ID and only timestamps an active owned link', async () => {
  const { pool, calls } = fixture([[{ role: 'Driver' }], [activeLink], { affectedRows: 1 }]);
  assert.deepEqual(await unlinkVehicle(pool, 1, 7), {
    linkId: 7, driverId: 1, vehicleId: 10, active: false,
  });
  assert.match(calls[1].sql, /users.*FOR UPDATE/);
  assert.deepEqual(calls[1].params, [1]);
  assert.match(calls[2].sql, /WHERE link_id = \? AND driver_id = \? FOR UPDATE/);
  assert.deepEqual(calls[2].params, [7, 1]);
  assert.match(calls[3].sql, /UPDATE drivervehicles SET unlinked_at = CURRENT_TIMESTAMP/);
  assert.match(calls[3].sql, /WHERE link_id = \? AND driver_id = \? AND unlinked_at IS NULL/);
  assert.deepEqual(calls[3].params, [7, 1]);
  assert.equal(calls.filter(c => c.sql && !c.sql.startsWith('SELECT')).length, 1);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

for (const [name, results, status] of [
  ['missing Driver', [[]], 404],
  ['Parent account', [[{ role: 'Parent' }]], 422],
  ['missing or other Driver association', [[{ role: 'Driver' }], []], 404],
  ['already unlinked', [[{ role: 'Driver' }], [{ ...activeLink, unlinked_at: new Date() }]], 409],
]) {
  test(`${name} rejects unlink and prevents a trip write`, async () => {
    const unlink = fixture([...results]);
    await assert.rejects(unlinkVehicle(unlink.pool, 1, 7), { status });
    assert.equal(unlink.calls.some(c => c.sql?.startsWith('UPDATE')), false);
    assert.deepEqual(unlink.calls.slice(-2), ['rollback', 'release']);
    const trip = fixture([...results]);
    let wroteTrip = false;
    await assert.rejects(withActiveVehicleLink(trip.pool, 1, 7, async () => {
      wroteTrip = true;
    }), { status });
    assert.equal(wroteTrip, false);
  });
}

test('conditional update affecting no row rolls back instead of reporting success', async () => {
  const { pool, calls } = fixture([[{ role: 'Driver' }], [activeLink], { affectedRows: 0 }]);
  await assert.rejects(unlinkVehicle(pool, 1, 7), { status: 409 });
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

for (const stage of ['update', 'commit', 'rollback']) {
  test(`${stage} failure never returns success and cleans up the connection`, async () => {
    const failure = new Error('simulated failure');
    const results = [[{ role: 'Driver' }], [activeLink],
      stage === 'commit' ? { affectedRows: 1 } : failure];
    const { pool, calls } = fixture(results, {
      commit: stage === 'commit' ? failure : undefined,
      rollback: stage === 'rollback' ? failure : undefined,
    });
    await assert.rejects(unlinkVehicle(pool, 1, 7), failure);
    assert.ok(calls.includes('rollback'));
    assert.equal(calls.includes('destroy'), stage === 'rollback');
    assert.equal(calls.at(-1), 'release');
  });
}

test('trip operation uses the locked transaction and a failed write rolls back', async () => {
  const { pool, calls } = fixture([[{ role: 'Driver' }], [activeLink]]);
  const failure = new Error('trip persistence failed');
  await assert.rejects(withActiveVehicleLink(pool, 1, 7, async (connection, link) => {
    assert.equal(typeof connection.execute, 'function');
    assert.deepEqual(link, activeLink);
    assert.equal(calls.includes('commit'), false);
    throw failure;
  }), failure);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

// In-memory transactional lock simulation; not a substitute for an InnoDB test.
function serializedPool() {
  let committed = { ...activeLink };
  let queue = Promise.resolve();
  return {
    async getConnection() {
      let unlock;
      let pending;
      return {
        async beginTransaction() {},
        async execute(sql) {
          if (sql.includes('FROM users')) {
            const previous = queue;
            queue = new Promise(resolve => { unlock = resolve; });
            await previous;
            pending = { ...committed };
            return [[{ role: 'Driver' }]];
          }
          if (sql.startsWith('SELECT')) return [[{ ...pending }]];
          assert.match(sql, /^UPDATE drivervehicles/);
          pending.unlinked_at = '2026-11-05 12:00:00';
          return [{ affectedRows: 1 }];
        },
        async commit() { committed = pending; unlock(); },
        async rollback() { unlock?.(); },
        release() {},
      };
    },
  };
}

test('two serialized unlink requests produce one success and one conflict', async () => {
  const pool = serializedPool();
  const results = await Promise.allSettled([
    unlinkVehicle(pool, 1, 7), unlinkVehicle(pool, 1, 7),
  ]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(results.find(r => r.status === 'rejected').reason.status, 409);
});

test('trip request queued after unlink cannot enter its write operation', async () => {
  const pool = serializedPool();
  let wroteTrip = false;
  const results = await Promise.allSettled([
    unlinkVehicle(pool, 1, 7),
    withActiveVehicleLink(pool, 1, 7, async () => { wroteTrip = true; }),
  ]);
  assert.equal(results[0].status, 'fulfilled');
  assert.equal(results[1].reason.status, 409);
  assert.equal(wroteTrip, false);
});

test('trip already holding the lock completes before unlink', async () => {
  const pool = serializedPool();
  const order = [];
  await Promise.all([
    withActiveVehicleLink(pool, 1, 7, async () => { order.push('trip'); }),
    unlinkVehicle(pool, 1, 7).then(() => { order.push('unlink'); }),
  ]);
  assert.deepEqual(order, ['trip', 'unlink']);
});

test('DELETE HTTP validation, ownership errors and safe database errors', async t => {
  // A separate node:test file runs in its own process. Inject only this app's pool.
  const db = require('./db');
  const original = db.getPool;
  let currentPool;
  let poolCalls = 0;
  db.getPool = () => { poolCalls++; return currentPool; };
  const app = require('./server');
  db.getPool = original;
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  async function request(id, body, raw = false) {
    return fetch(`${base}/api/vehicle-links/${id}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' },
      body: raw ? body : JSON.stringify(body),
    });
  }
  try {
    for (const id of ['0', '-1', '1.5', '1e2', '7abc', '01', '%207', '4294967296', '9007199254740992']) {
      assert.equal((await request(id, { driverId: 1 })).status, 400, id);
    }
    for (const body of [{}, { driverId: '1' }, { driverId: 0 }, { driverId: -1 },
      { driverId: 1.5 }, { driverId: 4294967296 }, { driverId: true }, [], null]) {
      assert.equal((await request('7', body)).status, 400);
    }
    assert.equal((await request('7', '{bad', true)).status, 400);
    assert.equal(poolCalls, 0, 'invalid input must not access MySQL');
    currentPool = fixture([[{ role: 'Driver' }], [activeLink], { affectedRows: 1 }]).pool;
    const success = await request('7', { driverId: 1 });
    assert.equal(success.status, 200);
    assert.deepEqual(await success.json(), {
      message: 'Vehicle unlinked successfully.',
      link: { linkId: 7, driverId: 1, vehicleId: 10, active: false },
    });
    for (const [results, status] of [
      [[[{ role: 'Driver' }], []], 404],
      [[[{ role: 'Driver' }], [{ ...activeLink, unlinked_at: '2026-11-05' }]], 409],
      [[[{ role: 'Parent' }]], 422],
    ]) {
      currentPool = fixture(results).pool;
      assert.equal((await request('7', { driverId: 1 })).status, status);
    }
    t.mock.method(console, 'error', () => {});
    currentPool = { async getConnection() { throw new Error('SECRET credentials and SQL'); } };
    const failure = await request('7', { driverId: 1 });
    assert.equal(failure.status, 503);
    assert.deepEqual(await failure.json(), { error: 'Vehicle unlinking is temporarily unavailable.' });
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
});

const test = require('node:test');
const assert = require('node:assert/strict');
const { createVehicleLink } = require('./vehicle-links');
const { safeDatabaseError, safeInvitationDiagnostic } = require('./db-diagnostics');

test('diagnostics include only validated error metadata, never secret details', () => {
  const error = Object.assign(new Error('secret message'), {
    code: 'ER_ACCESS_DENIED_ERROR', errno: 1045, sqlState: '28000',
    sql: 'secret SQL', sqlMessage: 'secret server message', password: 'secret',
  });
  assert.deepEqual(safeDatabaseError(error), {
    code: 'ER_ACCESS_DENIED_ERROR', errno: 1045, sqlState: '28000',
  });
  assert.deepEqual(safeDatabaseError({ code: 'unexpected detail!', errno: 'secret', sqlState: 'secret' }), {
    code: null, errno: null, sqlState: null,
  });
});

test('parent invitation diagnostics expose only stage, code and safe message', () => {
  const secret = 'raw-token-or-password';
  const diagnostic = safeInvitationDiagnostic(Object.assign(new Error(secret), {
    code: 'ER_COLUMNACCESS_DENIED_ERROR',
    failureStage: 'mysql-save-or-token-rotation',
    sqlMessage: secret,
  }));
  assert.deepEqual(diagnostic, {
    stage: 'mysql-save-or-token-rotation',
    code: 'ER_COLUMNACCESS_DENIED_ERROR',
    message: 'Database save or retry preparation failed.',
  });
  assert.equal(JSON.stringify(diagnostic).includes(secret), false);
});

function fixture(results) {
  const calls = [];
  const connection = {
    async beginTransaction() { calls.push('begin'); },
    async execute(sql, params) {
      calls.push({ sql, params });
      const result = results.shift();
      if (result instanceof Error) throw result;
      return [result];
    },
    async commit() { calls.push('commit'); },
    async rollback() { calls.push('rollback'); },
    release() { calls.push('release'); },
  };
  return { pool: { async getConnection() { return connection; } }, calls };
}

test('successful insert locks driver first, binds IDs and commits before release', async () => {
  const { pool, calls } = fixture([[{ role: 'Driver' }], [{ vehicle_id: 10 }], [], { insertId: 7 }]);
  assert.deepEqual(await createVehicleLink(pool, 1, 10), { linkId: 7, driverId: 1, vehicleId: 10, active: true });
  assert.match(calls[1].sql, /users.*FOR UPDATE/);
  assert.deepEqual(calls[1].params, [1]);
  assert.match(calls[3].sql, /unlinked_at IS NULL FOR SHARE/);
  assert.deepEqual(calls[4].params, [1, 10]);
  assert.deepEqual(calls.slice(-2), ['commit', 'release']);
});

for (const [name, results, status] of [
  ['missing driver', [[]], 404],
  ['non-driver user', [[{ role: 'Admin' }]], 422],
  ['missing vehicle', [[{ role: 'Driver' }], []], 404],
  ['active duplicate', [[{ role: 'Driver' }], [{}], [{ link_id: 7 }]], 409],
]) {
  test(`${name} rolls back without inserting`, async () => {
    const { pool, calls } = fixture(results);
    await assert.rejects(createVehicleLink(pool, 1, 10), { status });
    assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
    assert.equal(calls.some(call => call.sql?.startsWith('INSERT')), false);
  });
}

test('insert failure rolls back and releases connection', async () => {
  const failure = new Error('simulated database failure');
  const { pool, calls } = fixture([[{ role: 'Driver' }], [{}], [], failure]);
  await assert.rejects(createVehicleLink(pool, 1, 10), failure);
  assert.deepEqual(calls.slice(-2), ['rollback', 'release']);
});

test('HTTP health and invalid input work without database credentials', async () => {
  const app = require('./server');
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    assert.deepEqual(await health.json(), { status: 'ok' });
    for (const body of [{}, { driverId: '1', vehicleId: 10 }, { driverId: 1, vehicleId: -1 }]) {
      const response = await fetch(`${base}/api/vehicle-links`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      assert.equal(response.status, 400);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

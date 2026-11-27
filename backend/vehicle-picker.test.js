const test = require('node:test');
const assert = require('node:assert/strict');

let linked = false;
const vehicle = { vehicleId: 10, plateNumber: 'TEST-10', make: 'Toyota', model: 'Corolla', year: 2024 };
const connection = {
  async beginTransaction() {}, async commit() {}, async rollback() {}, release() {},
  async execute(sql, params) {
    if (sql.includes('FROM users')) {
      assert.deepEqual(params, [7]); // Always the authenticated user, never a body ID.
      return [[{ user_id: 7, role: 'Driver' }]];
    }
    if (sql.includes('FROM vehicles')) return [[{ vehicle_id: 10 }]];
    if (sql.startsWith('INSERT INTO drivervehicles')) {
      assert.deepEqual(params, [7, 10]);
      linked = true;
      return [{ insertId: 50 }];
    }
    if (sql.startsWith('INSERT INTO trips')) return [{ insertId: 90 }];
    if (sql.includes('FROM drivervehicles')) {
      return [linked ? [{ link_id: 50, vehicle_id: 10 }] : []];
    }
    throw new Error('Unexpected query');
  },
};
const pool = {
  async getConnection() { return connection; },
  async execute(sql, params) {
    assert.deepEqual(params, [7]);
    assert.match(sql, /dv\.driver_id = \? AND dv\.unlinked_at IS NULL/);
    assert.match(sql, /ORDER BY linkId DESC/);
    return [[{ ...vehicle, linkId: linked ? 50 : null }]];
  },
};
const db = require('./db');
db.getPool = () => pool;
const { createApp } = require('./server');

test('Driver can discover a vehicle, link it, reload its status and start a trip', async (t) => {
  const app = createApp({
    authenticate(req, res, next) {
      if (!req.headers.authorization) return res.status(401).json({ error: 'Log in required.' });
      req.auth = { user: { userId: 7, role: req.headers['x-test-role'] || 'Driver' } };
      next();
    },
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = { Authorization: 'Bearer test', 'Content-Type': 'application/json' };
  const post = (path, body) => fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });

  for (const path of ['/api/me/vehicles', '/api/me/vehicle-links']) {
    const options = path.endsWith('vehicle-links') ? { method: 'POST' } : {};
    assert.equal((await fetch(base + path, options)).status, 401);
    assert.equal((await fetch(base + path, { ...options, headers: { ...headers, 'x-test-role': 'Parent' } })).status, 403);
  }
  assert.equal((await post('/api/trips', {})).status, 409);
  const before = await fetch(base + '/api/me/vehicles', { headers });
  assert.deepEqual((await before.json()).vehicles, [{ ...vehicle, linkId: null }]);
  assert.equal((await post('/api/me/vehicle-links', { vehicleId: '10' })).status, 400);
  assert.equal((await post('/api/me/vehicle-links', { vehicleId: 4294967296 })).status, 400);
  const created = await post('/api/me/vehicle-links', { vehicleId: 10, driverId: 999 });
  assert.equal(created.status, 201);
  assert.deepEqual((await created.json()).link, { linkId: 50, driverId: 7, vehicleId: 10, active: true });
  const after = await fetch(base + '/api/me/vehicles', { headers });
  assert.deepEqual((await after.json()).vehicles, [{ ...vehicle, linkId: 50 }]);
  assert.equal((await post('/api/me/vehicle-links', { vehicleId: 10 })).status, 409);
  const trip = await post('/api/trips', {});
  assert.equal(trip.status, 201);
  assert.equal((await trip.json()).trip.vehicleId, 10);
});

const { fetchVehicles, linkVehicle } = require('../DriverSafetyApp/src/lib/vehicleApi');

test('vehicle client sends a token and handles empty lists, failures and successful linking', async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async (url, options) => {
    assert.equal(options.headers.Authorization, 'Bearer token');
    assert.equal(url, 'http://test/api/me/vehicles');
    return { status: 200, async json() { return { vehicles: [] }; } };
  };
  assert.deepEqual(await fetchVehicles('http://test', 'token'), { ok: true, vehicles: [] });
  globalThis.fetch = async (url, options) => {
    assert.equal(url, 'http://test/api/me/vehicle-links');
    assert.deepEqual(JSON.parse(options.body), { vehicleId: 10 });
    return { status: 201, async json() { return { link: { linkId: 50 } }; } };
  };
  assert.deepEqual(await linkVehicle('http://test', 'token', 10), { ok: true, link: { linkId: 50 } });
  globalThis.fetch = async () => ({ status: 409, async json() { return { error: 'Already linked.' }; } });
  assert.deepEqual(await linkVehicle('http://test', 'token', 10), { ok: false, message: 'Already linked.' });
  globalThis.fetch = async () => { throw new Error('Offline'); };
  assert.equal((await fetchVehicles('http://test', 'token')).ok, false);
});

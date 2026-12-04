const test = require('node:test');
const assert = require('node:assert/strict');
const { startTrip, endTrip, listCompletedTrips, getTripDetails, distanceKm } = require('./trips');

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

// UC-11 View Trip History
function fakeQueryPool(results) {
  const calls = [];
  return { calls, async execute(sql, params) { calls.push({ sql, params }); return [results.shift()]; } };
}

test('lists only the Driver\'s completed trips with duration, distance and score', async () => {
  const pool = fakeQueryPool([
    [
      { trip_id: 12, start_time: new Date('2026-11-20T10:00:00Z'), end_time: new Date('2026-11-20T10:30:00Z'), score_value: '87.50' },
      { trip_id: 11, start_time: new Date('2026-11-19T08:00:00Z'), end_time: new Date('2026-11-19T08:05:00Z'), score_value: null },
    ],
    [
      { trip_id: 11, latitude: '43.0000000', longitude: '-80.0000000' },
      { trip_id: 11, latitude: '43.0100000', longitude: '-80.0000000' },
      { trip_id: 12, latitude: '43.0000000', longitude: '-80.0000000' },
    ],
  ]);
  const trips = await listCompletedTrips(pool, 7);
  assert.deepEqual(trips, [
    { tripId: 12, startTime: '2026-11-20T10:00:00.000Z', durationSeconds: 1800, distanceKm: 0, score: 87.5 },
    { tripId: 11, startTime: '2026-11-19T08:00:00.000Z', durationSeconds: 300, distanceKm: 1.11, score: null },
  ]);
  assert.match(pool.calls[0].sql, /dv\.driver_id = \?/);
  assert.match(pool.calls[0].sql, /status = 'Completed'/);
  assert.match(pool.calls[0].sql, /ORDER BY t\.start_time DESC/);
  assert.deepEqual(pool.calls[0].params, [7]);
  assert.deepEqual(pool.calls[1].params, [12, 11]);
});

test('returns an empty list without reading GPS data when there are no trips', async () => {
  const pool = fakeQueryPool([[]]);
  assert.deepEqual(await listCompletedTrips(pool, 7), []);
  assert.equal(pool.calls.length, 1);
});

test('rejects an invalid driverId for trip history', async () => {
  await assert.rejects(listCompletedTrips(fakeQueryPool([]), 0), { status: 400 });
});

test('distanceKm uses the haversine formula', () => {
  assert.equal(Math.round(distanceKm({ lat: 0, lon: 0 }, { lat: 1, lon: 0 }) * 10) / 10, 111.2);
});

// UC-11 Trip Details
test('returns one trip with distance, speeds, score and event counts', async () => {
  const pool = fakeQueryPool([
    [{ trip_id: 11, start_time: new Date('2026-11-19T08:00:00Z'), end_time: new Date('2026-11-19T08:05:00Z'),
      score_value: '72.00', speeding_events: 2, hard_acceleration_events: 1, hard_braking_events: 3 }],
    [
      { latitude: '43.0000000', longitude: '-80.0000000', speed: '30.000' },
      { latitude: '43.0100000', longitude: '-80.0000000', speed: '60.000' },
      { latitude: '43.0100000', longitude: '-80.0000000', speed: null },
    ],
  ]);
  const trip = await getTripDetails(pool, 7, 11);
  assert.deepEqual(trip, {
    tripId: 11, startTime: '2026-11-19T08:00:00.000Z', endTime: '2026-11-19T08:05:00.000Z',
    distanceKm: 1.11, averageSpeedKmh: 45, maxSpeedKmh: 60, score: 72,
    speedingEvents: 2, hardAccelerationEvents: 1, hardBrakingEvents: 3,
  });
  assert.match(pool.calls[0].sql, /dv\.driver_id = \?/);
  assert.deepEqual(pool.calls[0].params, [11, 7]);
});

test('another Driver\'s trip or an unknown trip is not found', async () => {
  await assert.rejects(getTripDetails(fakeQueryPool([[]]), 7, 99), { status: 404 });
});

test('a trip without a score has no score or event counts', async () => {
  const pool = fakeQueryPool([
    [{ trip_id: 11, start_time: new Date('2026-11-19T08:00:00Z'), end_time: new Date('2026-11-19T08:05:00Z'),
      score_value: null, speeding_events: null, hard_acceleration_events: null, hard_braking_events: null }],
    [],
  ]);
  const trip = await getTripDetails(pool, 7, 11);
  assert.equal(trip.score, null);
  assert.equal(trip.speedingEvents, null);
  assert.equal(trip.averageSpeedKmh, null);
  assert.equal(trip.distanceKm, 0);
});

test('rejects an invalid tripId before touching the database', async () => {
  const pool = fakeQueryPool([]);
  await assert.rejects(getTripDetails(pool, 7, NaN), { status: 400 });
  assert.equal(pool.calls.length, 0);
});

// UC-3 End Trip
const END = new Date('2026-11-13T23:55:00.000Z');
const sample = (n) => ({ timestamp: `2026-11-13T23:5${n}:00.000Z`, lat: 43.47, lng: -80.54, speed: 40, accel: 1.01 });

test('saves the samples, then marks the trip Completed in one transaction', async () => {
  const points = [{ speed: 40, acceleration: 1.01 }, { speed: 40, acceleration: 1.01 }];
  const pool = fakePool([[{ trip_id: 11, start_time: START, status: 'InProgress', end_time: null }], {}, {}, points, {}]);
  const result = await endTrip(pool, 7, 11, [sample(1), sample(2)], () => END);
  assert.deepEqual(result, { tripId: 11, status: 'Completed', endTime: END.toISOString(), savedSamples: 2 });
  const sqls = pool.calls.filter((c) => c.sql).map((c) => c.sql);
  assert.match(sqls[0], /dv\.driver_id = \? FOR UPDATE/);
  assert.match(sqls[1], /^INSERT INTO tripdata/);
  assert.match(sqls[2], /status = 'Completed'/);
  assert.match(sqls[3], /SELECT speed, acceleration FROM tripdata/);
  assert.match(sqls[4], /^INSERT INTO drivingscores/);
  const score = pool.calls.find((c) => c.sql && c.sql.startsWith('INSERT INTO drivingscores'));
  assert.deepEqual(score.params, [11, 100, 0, 0, 0]);
  const insert = pool.calls.find((c) => c.sql && c.sql.startsWith('INSERT INTO tripdata'));
  assert.equal(insert.params.length, 12);
  assert.deepEqual(insert.params.slice(0, 5), [11, 43.47, -80.54, 40, 1.01]);
  const update = pool.calls.find((c) => c.sql && c.sql.startsWith('UPDATE trips'));
  assert.deepEqual(update.params, [END, 2, 11]);
  assert.ok(pool.calls.includes('commit'));
});

test('a trip that is already Completed answers success without saving again (Retry)', async () => {
  const pool = fakePool([[{ trip_id: 11, start_time: START, status: 'Completed', end_time: END }]]);
  const result = await endTrip(pool, 7, 11, [sample(1)]);
  assert.equal(result.status, 'Completed');
  assert.ok(!pool.calls.some((c) => c.sql && c.sql.startsWith('INSERT')));
});

test('a trip with no samples is Cancelled, not Completed', async () => {
  const pool = fakePool([[{ trip_id: 11, start_time: START, status: 'InProgress', end_time: null }], {}]);
  const result = await endTrip(pool, 7, 11, [], () => END);
  assert.equal(result.status, 'Cancelled');
  assert.match(pool.calls.find((c) => c.sql && c.sql.startsWith('UPDATE')).sql, /'Cancelled'/);
});

test('another Driver\'s trip is not found and nothing is saved', async () => {
  const pool = fakePool([[]]);
  await assert.rejects(endTrip(pool, 7, 99, [sample(1)]), { status: 404 });
  assert.ok(pool.calls.includes('rollback'));
});

test('a database failure rolls everything back so the trip stays InProgress', async () => {
  const calls = [];
  const connection = {
    async beginTransaction() {}, async commit() { calls.push('commit'); }, async rollback() { calls.push('rollback'); },
    release() {}, destroy() {},
    async execute(sql) {
      if (sql.startsWith('UPDATE')) throw new Error('Trip data persistence is incomplete.');
      return [sql.startsWith('SELECT') ? [{ trip_id: 11, start_time: START, status: 'InProgress', end_time: null }] : {}];
    },
  };
  await assert.rejects(endTrip({ async getConnection() { return connection; } }, 7, 11, [sample(1)]));
  assert.deepEqual(calls, ['rollback']);
});

test('rejects invalid samples before touching the database', async () => {
  for (const bad of [null, [{ ...sample(1), lat: 200 }], [{ ...sample(1), timestamp: 'nope' }], [{ ...sample(1), speed: -1 }]]) {
    const pool = fakePool([]);
    await assert.rejects(endTrip(pool, 7, 11, bad), { status: 400 });
    assert.equal(pool.calls.length, 0);
  }
});

test('rejects coerced or missing timestamps before acquiring a connection (AB#112)', async () => {
  for (const timestamp of [null, undefined, true, false, 0, 1794613860000, [], {}, '', '   ', 'invalid']) {
    const pool = { async getConnection() { assert.fail('Invalid input must not acquire a connection.'); } };
    await assert.rejects(endTrip(pool, 7, 11, [{ ...sample(1), timestamp }]), { status: 400 });
  }
});

test('rejects malformed sample entries and invalid numeric fields (AB#112)', async () => {
  const badSamples = [null, true, 42, 'sample', [], {},
    { ...sample(1), lat: '43.47' }, { ...sample(1), lat: -91 },
    { ...sample(1), lng: 181 }, { ...sample(1), lng: -181 },
    { ...sample(1), speed: '40' }, { ...sample(1), accel: '1.01' },
    { ...sample(1), lat: NaN }, { ...sample(1), speed: Infinity },
    { ...sample(1), accel: Infinity }];
  for (const bad of badSamples) {
    const pool = { async getConnection() { assert.fail('Invalid input must not acquire a connection.'); } };
    await assert.rejects(endTrip(pool, 7, 11, [sample(1), bad]), {
      status: 400, message: 'Sample 2 is not valid.',
    });
  }
});

test('rejects oversized batches before acquiring a connection (AB#112)', async () => {
  const pool = { async getConnection() { assert.fail('Oversized input must not acquire a connection.'); } };
  await assert.rejects(endTrip(pool, 7, 11, Array(50001).fill(sample(1))), { status: 413 });
});

// A transaction fixture keeps pending writes separate from committed state.
// This checks the service's transaction boundaries, not real MySQL durability.
function uploadTransactionPool(failAt) {
  const state = { status: 'InProgress', endTime: null, expectedCount: null, samples: [] };
  const calls = [];
  const scores = [];
  let pending;
  let pendingScores;
  let inserts = 0;
  let injected = false;
  function fail(stage) {
    if (!injected && stage === failAt) {
      injected = true;
      throw new Error(`Injected ${stage} failure`);
    }
  }
  const connection = {
    async beginTransaction() {
      calls.push('begin');
      inserts = 0;
      pending = { ...state, samples: [...state.samples] };
      pendingScores = [];
    },
    async execute(rawSql, params) {
      const sql = rawSql.trim();
      // Score calculation reads the saved points, then writes one drivingscores row.
      if (sql.startsWith('SELECT speed, acceleration FROM tripdata')) {
        calls.push('score-read');
        return [pending.samples.map((r) => ({ speed: r[3], acceleration: r[4] }))];
      }
      if (sql.startsWith('INSERT INTO drivingscores')) {
        calls.push('score');
        pendingScores.push(params);
        return [{ affectedRows: 1 }];
      }
      if (sql.startsWith('SELECT')) {
        calls.push('lock');
        return [[{ trip_id: 11, start_time: START, status: pending.status, end_time: pending.endTime }]];
      }
      if (sql.startsWith('INSERT')) {
        inserts += 1;
        calls.push(`insert:${params.length / 6}`);
        fail(`insert${inserts}`);
        for (let i = 0; i < params.length; i += 6) pending.samples.push(params.slice(i, i + 6));
        return [{ affectedRows: params.length / 6 }];
      }
      assert.match(sql, /UPDATE trips SET status = 'Completed'/);
      calls.push('complete');
      fail('update');
      [pending.endTime, pending.expectedCount] = params;
      pending.status = 'Completed';
      return [{ affectedRows: 1 }];
    },
    async commit() {
      calls.push('commit');
      fail('commit');
      Object.assign(state, pending);
      scores.push(...pendingScores);
    },
    async rollback() { calls.push('rollback'); pending = null; pendingScores = null; },
    release() { calls.push('release'); },
    destroy() { calls.push('destroy'); },
  };
  return { state, calls, scores, async getConnection() { return connection; } };
}

test('commits all upload batches, end time and Completed together (AB#113)', async () => {
  const pool = uploadTransactionPool();
  const samples = Array.from({ length: 1001 }, () => sample(1));
  const result = await endTrip(pool, 7, 11, samples, () => END);
  assert.deepEqual(pool.calls, ['begin', 'lock', 'insert:500', 'insert:500', 'insert:1', 'complete', 'score-read', 'score', 'commit', 'release']);
  assert.deepEqual(pool.scores, [[11, 100, 0, 0, 0]]);
  assert.equal(result.savedSamples, 1001);
  assert.equal(pool.state.samples.length, 1001);
  assert.equal(pool.state.status, 'Completed');
  assert.equal(pool.state.expectedCount, 1001);
  assert.equal(pool.state.endTime, END);
});

for (const stage of ['insert1', 'insert2', 'update', 'commit']) {
  test(`rolls back ${stage} failure and allows a clean upload retry (AB#113)`, async () => {
    const pool = uploadTransactionPool(stage);
    const samples = Array.from({ length: 501 }, () => sample(1));
    await assert.rejects(endTrip(pool, 7, 11, samples, () => END), {
      message: `Injected ${stage} failure`,
    });
    assert.deepEqual(pool.state, { status: 'InProgress', endTime: null, expectedCount: null, samples: [] });
    assert.deepEqual(pool.calls.slice(-2), ['rollback', 'release']);
    if (stage.startsWith('insert')) assert.ok(!pool.calls.includes('complete'));
    if (stage !== 'commit') assert.ok(!pool.calls.includes('commit'));

    const result = await endTrip(pool, 7, 11, samples, () => END);
    assert.equal(result.status, 'Completed');
    assert.equal(pool.state.samples.length, 501);
    assert.equal(pool.state.expectedCount, 501);
    assert.equal(pool.state.endTime, END);
    assert.equal(pool.scores.length, 1);
  });
}

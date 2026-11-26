// UC-2 Start Trip (AB#85): when the Driver taps Start Trip, a trip row is created
// with status InProgress and the start time, and its ID goes back to the app.

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

function validDriverId(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 4294967295;
}

// A trip belongs to a Driver-Vehicle link (trips.link_id), so the Driver needs an
// active vehicle link. The most recent active link is used.
async function startTrip(pool, driverId, now = () => new Date()) {
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Same lock order as vehicle-links.js (driver first, link second), so an
    // unlink running at the same time cannot slip in between the check and the INSERT.
    const [drivers] = await connection.execute(
      'SELECT user_id, role FROM users WHERE user_id = ? FOR UPDATE', [driverId]
    );
    if (!drivers.length) throw apiError(404, 'Driver not found.');
    if (drivers[0].role !== 'Driver') throw apiError(422, 'User is not a Driver.');

    const [links] = await connection.execute(
      `SELECT link_id, vehicle_id FROM drivervehicles
       WHERE driver_id = ? AND unlinked_at IS NULL
       ORDER BY link_id DESC LIMIT 1 FOR SHARE`,
      [driverId]
    );
    if (!links.length) throw apiError(409, 'Link a vehicle before starting a trip.');

    const startTime = now();
    const [result] = await connection.execute(
      "INSERT INTO trips (link_id, start_time, status) VALUES (?, ?, 'InProgress')",
      [links[0].link_id, startTime]
    );
    await connection.commit();
    return {
      tripId: result.insertId,
      linkId: links[0].link_id,
      vehicleId: links[0].vehicle_id,
      status: 'InProgress',
      startTime: startTime.toISOString(),
    };
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      connection.destroy();
    }
    throw error;
  } finally {
    connection.release();
  }
}

// UC-11 View Trip History (Flow 2-3): the Driver's completed trips, newest first, each with
// date/start time, duration, distance and score. Only the Driver's own trips (NFR-1):
// the Driver comes from the login token and every trip is reached through their own links.
async function listCompletedTrips(pool, driverId) {
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  const [trips] = await pool.execute(
    `SELECT t.trip_id, t.start_time, t.end_time, s.score_value
     FROM trips t
     JOIN drivervehicles dv ON dv.link_id = t.link_id
     LEFT JOIN drivingscores s ON s.trip_id = t.trip_id
     WHERE dv.driver_id = ? AND t.status = 'Completed'
     ORDER BY t.start_time DESC, t.trip_id DESC`,
    [driverId]
  );
  if (!trips.length) return [];

  // Distance = sum of the straight-line steps between consecutive GPS samples.
  const ids = trips.map((t) => t.trip_id);
  const [points] = await pool.execute(
    `SELECT trip_id, latitude, longitude FROM tripdata
     WHERE trip_id IN (${ids.map(() => '?').join(', ')})
     ORDER BY trip_id, recorded_at, data_id`,
    ids
  );
  const distances = new Map();
  const last = new Map();
  for (const p of points) {
    const here = { lat: Number(p.latitude), lon: Number(p.longitude) };
    const before = last.get(p.trip_id);
    if (before) distances.set(p.trip_id, (distances.get(p.trip_id) || 0) + distanceKm(before, here));
    last.set(p.trip_id, here);
  }

  return trips.map((t) => {
    const start = new Date(t.start_time);
    const end = new Date(t.end_time);
    return {
      tripId: t.trip_id,
      startTime: start.toISOString(),
      durationSeconds: Math.max(0, Math.round((end - start) / 1000)),
      distanceKm: Math.round((distances.get(t.trip_id) || 0) * 100) / 100,
      score: t.score_value === null || t.score_value === undefined ? null : Number(t.score_value),
    };
  });
}

// Haversine distance between two GPS points, in kilometres.
function distanceKm(a, b) {
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

module.exports = { startTrip, listCompletedTrips, distanceKm };

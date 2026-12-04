// UC-2 Start Trip (AB#85): when the Driver taps Start Trip, a trip row is created
// with status InProgress and the start time, and its ID goes back to the app.

const { calculateDrivingScore } = require('./trip-score');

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

// UC-11 View Trip History (Flow 4-5), Trip Details: one completed trip with its
// start and end time, distance, average and maximum speed, score and event counts.
// The trip is found only through the Driver's own links, so another Driver's trip
// answers 404 just like a trip that does not exist (NFR-1).
async function getTripDetails(pool, driverId, tripId) {
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  if (!validDriverId(tripId)) throw apiError(400, 'tripId must be a positive integer.');
  const [trips] = await pool.execute(
    `SELECT t.trip_id, t.start_time, t.end_time, s.score_value,
            s.speeding_events, s.hard_acceleration_events, s.hard_braking_events
     FROM trips t
     JOIN drivervehicles dv ON dv.link_id = t.link_id
     LEFT JOIN drivingscores s ON s.trip_id = t.trip_id
     WHERE t.trip_id = ? AND dv.driver_id = ? AND t.status = 'Completed'`,
    [tripId, driverId]
  );
  if (!trips.length) throw apiError(404, 'Trip not found.');
  const t = trips[0];

  const [points] = await pool.execute(
    `SELECT latitude, longitude, speed FROM tripdata
     WHERE trip_id = ? ORDER BY recorded_at, data_id`,
    [tripId]
  );
  const route = points.map((p) => ({ latitude: Number(p.latitude), longitude: Number(p.longitude) }));
  let distance = 0;
  for (let i = 1; i < route.length; i += 1) {
    distance += distanceKm({ lat: route[i - 1].latitude, lon: route[i - 1].longitude },
      { lat: route[i].latitude, lon: route[i].longitude });
  }
  const speeds = points.filter((p) => p.speed !== null && p.speed !== undefined).map((p) => Number(p.speed));
  const round1 = (n) => Math.round(n * 10) / 10;
  const scored = t.score_value !== null && t.score_value !== undefined;

  return {
    tripId: t.trip_id,
    startTime: new Date(t.start_time).toISOString(),
    endTime: new Date(t.end_time).toISOString(),
    distanceKm: Math.round(distance * 100) / 100,
    averageSpeedKmh: speeds.length ? round1(speeds.reduce((a, b) => a + b, 0) / speeds.length) : null,
    maxSpeedKmh: speeds.length ? round1(Math.max(...speeds)) : null,
    score: scored ? Number(t.score_value) : null,
    speedingEvents: scored ? t.speeding_events : null,
    hardAccelerationEvents: scored ? t.hard_acceleration_events : null,
    hardBrakingEvents: scored ? t.hard_braking_events : null,
  };
}

const MAX_SAMPLES = 50000; // about 14 hours at one sample per second
const INSERT_BATCH = 500;

function finiteOrNull(value) {
  return value === null || value === undefined ? null : (Number.isFinite(value) ? value : NaN);
}

// Checks the samples the app sends and turns them into tripdata rows.
function validateSamples(samples) {
  if (!Array.isArray(samples)) throw apiError(400, 'samples must be an array.');
  if (samples.length > MAX_SAMPLES) throw apiError(413, 'Too many samples for one trip.');
  return samples.map((s, i) => {
    // Date coerces null, booleans and numbers into valid dates. The app sends
    // timestamp strings, so reject other types before attempting to parse them.
    if (!s || typeof s !== 'object' || Array.isArray(s)
      || typeof s.timestamp !== 'string' || !s.timestamp.trim()) {
      throw apiError(400, `Sample ${i + 1} is not valid.`);
    }
    const recordedAt = new Date(s?.timestamp);
    const lat = s?.lat;
    const lng = s?.lng;
    const speed = finiteOrNull(s?.speed);
    const accel = finiteOrNull(s?.accel);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90
      || !Number.isFinite(lng) || lng < -180 || lng > 180
      || Number.isNaN(recordedAt.getTime())
      || Number.isNaN(speed) || (speed !== null && speed < 0) || Number.isNaN(accel)) {
      throw apiError(400, `Sample ${i + 1} is not valid.`);
    }
    return [lat, lng, speed, accel, recordedAt];
  });
}

// UC-3 End Trip (US-11): save the trip data and only then mark the trip Completed (NFR-4).
// Everything happens in one transaction, so a failure saves nothing and the trip stays
// InProgress; the app can then send the same data again (Retry).
// If the trip is already Completed (the first request was saved but its answer was lost),
// it answers success again without saving the data twice.
// A trip with no samples cannot be Completed (the database needs at least one), so it is
// marked Cancelled instead.
async function endTrip(pool, driverId, tripId, samples, now = () => new Date()) {
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  if (!validDriverId(tripId)) throw apiError(400, 'tripId must be a positive integer.');
  const rows = validateSamples(samples);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [trips] = await connection.execute(
      `SELECT t.trip_id, t.start_time, t.status, t.end_time FROM trips t
       JOIN drivervehicles dv ON dv.link_id = t.link_id
       WHERE t.trip_id = ? AND dv.driver_id = ? FOR UPDATE`,
      [tripId, driverId]
    );
    if (!trips.length) throw apiError(404, 'Trip not found.');
    const trip = trips[0];
    if (trip.status === 'Completed' || trip.status === 'Cancelled') {
      await connection.commit();
      return { tripId, status: trip.status, endTime: new Date(trip.end_time).toISOString(), savedSamples: 0 };
    }

    const start = new Date(trip.start_time);
    const current = now();
    const endTime = current < start ? start : current;

    if (!rows.length) {
      await connection.execute("UPDATE trips SET status = 'Cancelled', end_time = ? WHERE trip_id = ?", [endTime, tripId]);
      await connection.commit();
      return { tripId, status: 'Cancelled', endTime: endTime.toISOString(), savedSamples: 0 };
    }

    for (let i = 0; i < rows.length; i += INSERT_BATCH) {
      const batch = rows.slice(i, i + INSERT_BATCH);
      await connection.execute(
        `INSERT INTO tripdata (trip_id, latitude, longitude, speed, acceleration, recorded_at)
         VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?)').join(', ')}`,
        batch.flatMap((r) => [tripId, ...r])
      );
    }
    // The database trigger checks that exactly this many samples were saved.
    await connection.execute(
      "UPDATE trips SET status = 'Completed', end_time = ?, expected_data_count = ? WHERE trip_id = ?",
      [endTime, rows.length, tripId]
    );
    const result = await calculateDrivingScore(connection, tripId);
    await connection.execute(
      `INSERT INTO drivingscores (trip_id, score_value, speeding_events, hard_acceleration_events, hard_braking_events)
       VALUES (?, ?, ?, ?, ?)`,
      [tripId, result.score_value, result.speeding_events, result.hard_acceleration_events, result.hard_braking_events]
    );
    await connection.commit();
    return { tripId, status: 'Completed', endTime: endTime.toISOString(), savedSamples: rows.length };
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

module.exports = { startTrip, endTrip, listCompletedTrips, getTripDetails, distanceKm };

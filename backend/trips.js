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

module.exports = { startTrip };

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

async function createVehicleLink(pool, driverId, vehicleId) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // All API writers must lock the driver first, on this same connection.
    const [drivers] = await connection.execute(
      'SELECT user_id, role FROM users WHERE user_id = ? FOR UPDATE', [driverId]
    );
    if (!drivers.length) throw apiError(404, 'Driver not found.');
    if (drivers[0].role !== 'Driver') throw apiError(422, 'User is not a Driver.');

    const [vehicles] = await connection.execute(
      'SELECT vehicle_id FROM vehicles WHERE vehicle_id = ? FOR SHARE', [vehicleId]
    );
    if (!vehicles.length) throw apiError(404, 'Vehicle not found.');

    // A locking read sees current committed data, including a preceding request.
    const [existing] = await connection.execute(
      `SELECT link_id FROM drivervehicles
       WHERE driver_id = ? AND vehicle_id = ? AND unlinked_at IS NULL FOR SHARE`,
      [driverId, vehicleId]
    );
    if (existing.length) throw apiError(409, 'This driver and vehicle are already actively linked.');

    const [result] = await connection.execute(
      'INSERT INTO drivervehicles (driver_id, vehicle_id) VALUES (?, ?)',
      [driverId, vehicleId]
    );
    await connection.commit();
    return { linkId: result.insertId, driverId, vehicleId, active: true };
  } catch (error) {
    try {
      await connection.rollback();
    } catch {
      // Never return a connection with an uncertain transaction to the pool.
      connection.destroy();
    }
    throw error;
  } finally {
    connection.release();
  }
}

module.exports = { createVehicleLink };

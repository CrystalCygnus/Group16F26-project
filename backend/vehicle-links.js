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

// Keep the check and any trip INSERT on this same connection/transaction.
// Checking activity first and writing later would race with an unlink request.
// driverId is caller-supplied in development; this is NOT authentication.
async function withActiveVehicleLink(pool, driverId, linkId, operation) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    // Match createVehicleLink's lock order: driver first, association second.
    const [drivers] = await connection.execute(
      'SELECT user_id, role FROM users WHERE user_id = ? FOR UPDATE', [driverId]
    );
    if (!drivers.length) throw apiError(404, 'Driver not found.');
    if (drivers[0].role !== 'Driver') throw apiError(422, 'User is not a Driver.');

    const [links] = await connection.execute(
      `SELECT link_id, driver_id, vehicle_id, unlinked_at FROM drivervehicles
       WHERE link_id = ? AND driver_id = ? FOR UPDATE`, [linkId, driverId]
    );
    // Do not reveal whether another driver's association exists.
    if (!links.length) throw apiError(404, 'Vehicle association not found for this Driver.');
    if (links[0].unlinked_at !== null) {
      throw apiError(409, 'Vehicle association is no longer active.');
    }

    const result = await operation(connection, links[0]);
    await connection.commit();
    return result;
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

async function unlinkVehicle(pool, driverId, linkId) {
  return withActiveVehicleLink(pool, driverId, linkId, async (connection, link) => {
    const [result] = await connection.execute(
      `UPDATE drivervehicles SET unlinked_at = CURRENT_TIMESTAMP
       WHERE link_id = ? AND driver_id = ? AND unlinked_at IS NULL`,
      [linkId, driverId]
    );
    if (result.affectedRows !== 1) {
      throw apiError(409, 'Vehicle association is no longer active.');
    }
    // Keep the association and its ID: historical trips can still reference it.
    return { linkId: link.link_id, driverId: link.driver_id,
      vehicleId: link.vehicle_id, active: false };
  });
}

// Include only this Driver's active associations. The newest link is the one
// startTrip uses, even when the Driver has more than one active association.
async function listVehiclesForDriver(pool, driverId) {
  const [rows] = await pool.execute(
    `SELECT v.vehicle_id AS vehicleId, v.plate_number AS plateNumber,
            v.make, v.model, v.year, MAX(dv.link_id) AS linkId
     FROM vehicles v
     LEFT JOIN drivervehicles dv ON dv.vehicle_id = v.vehicle_id
       AND dv.driver_id = ? AND dv.unlinked_at IS NULL
     GROUP BY v.vehicle_id, v.plate_number, v.make, v.model, v.year
     ORDER BY linkId DESC, v.vehicle_id ASC`,
    [driverId]
  );
  return rows;
}

module.exports = { createVehicleLink, unlinkVehicle, withActiveVehicleLink, listVehiclesForDriver };

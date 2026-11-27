// Read-only persistence check using the existing db.js and local .env.
const { getPool } = require('./db');
const { safeDatabaseError } = require('./db-diagnostics');

async function main() {
  const [rawDriverId, rawLinkId, ...extra] = process.argv.slice(2);
  const valid = value => typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) &&
    Number(value) <= 4294967295;
  if (extra.length || !valid(rawDriverId) || !valid(rawLinkId)) {
    console.error('Usage: node verify-vehicle-link.js <driverId> <linkId>');
    process.exitCode = 1;
    return;
  }
  let pool;
  try {
    pool = getPool();
    const [rows] = await pool.execute(
      `SELECT link_id, driver_id, vehicle_id, unlinked_at,
              (unlinked_at IS NULL) AS active
       FROM drivervehicles WHERE driver_id = ? AND link_id = ?`,
      [Number(rawDriverId), Number(rawLinkId)]
    );
    if (!rows.length) {
      console.error('No association found for these IDs.');
      process.exitCode = 1;
      return;
    }
    console.log(JSON.stringify(rows[0], null, 2));
  } catch (error) {
    console.error('Persistence check failed:', safeDatabaseError(error));
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}

main();

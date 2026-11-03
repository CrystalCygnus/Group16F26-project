// Read-only diagnosis. No INSERT, UPDATE, DDL, or credentials in output.
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { getPool } = require('./db');
const { safeDatabaseError } = require('./db-diagnostics');

async function diagnose() {
  const envPath = path.join(__dirname, '.env');
  const file = fs.existsSync(envPath) ? dotenv.parse(fs.readFileSync(envPath)) : {};
  for (const key of ['DB_HOST', 'DB_PORT', 'DB_NAME', 'DB_USER', 'DB_PASSWORD']) {
    console.log({ key, presentInFile: Object.hasOwn(file, key),
      effectiveNonempty: Boolean(process.env[key]),
      overriddenByEnvironment: Object.hasOwn(file, key) && file[key] !== process.env[key] });
  }
  console.log({ correctDatabase: process.env.DB_NAME === 'driver_monitoring_dev',
    rootUser: process.env.DB_USER?.toLowerCase() === 'root' });

  let pool;
  let stage = 'configuration';
  try {
    pool = getPool();
    stage = 'connect';
    const connection = await pool.getConnection();
    try {
      stage = 'database identity';
      const [rows] = await connection.query('SELECT DATABASE() AS db');
      console.log({ stage, correctDatabase: rows[0].db === 'driver_monitoring_dev' });
      for (const [label, sql] of [
        ['driver read', 'SELECT user_id, role FROM users WHERE user_id = 1'],
        ['vehicle read', 'SELECT vehicle_id FROM vehicles WHERE vehicle_id = 1'],
        ['link read', 'SELECT link_id FROM drivervehicles WHERE driver_id = 1 AND vehicle_id = 1 AND unlinked_at IS NULL'],
      ]) {
        stage = label;
        const [result] = await connection.execute(sql);
        console.log({ stage, rowCount: result.length });
      }
      console.log('Read-only checks passed. Write and locking privileges are not verified.');
    } finally {
      connection.release();
    }
  } catch (error) {
    console.error('Database diagnosis failed:', { stage, ...safeDatabaseError(error) });
    process.exitCode = 1;
  } finally {
    if (pool) await pool.end();
  }
}

diagnose().catch(() => {
  console.error('Unable to read local configuration; no secret details logged.');
  process.exitCode = 1;
});

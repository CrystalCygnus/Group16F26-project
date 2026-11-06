const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const mysql = require('mysql2/promise');
const { withUtcSessions } = require('./utc-pool');

let pool;

function getPool() {
  if (pool) return pool;
  const { DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME } = process.env;
  if (!DB_HOST || !DB_USER || !DB_PASSWORD || DB_NAME !== 'driver_monitoring_dev') {
    throw new Error('Database configuration is incomplete or targets the wrong database.');
  }
  if (DB_USER.toLowerCase() === 'root') {
    throw new Error('Use a restricted application database user instead of root.');
  }
  const port = Number(DB_PORT || 3306);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid database port.');
  }
  pool = withUtcSessions(mysql.createPool({
    host: DB_HOST, port, user: DB_USER, password: DB_PASSWORD, database: DB_NAME,
    waitForConnections: true, connectionLimit: 5, queueLimit: 20,
    connectTimeout: 5000,
    // Serialize/parse Date values as UTC in both text and prepared protocols.
    // withUtcSessions separately sets MySQL's TIMESTAMP/CURRENT_TIMESTAMP zone.
    timezone: 'Z',
  }));
  return pool;
}

module.exports = { getPool };

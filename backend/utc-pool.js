// Client-side timezone conversion and server session timezone are independent.
// Await session setup on EVERY checkout, including pooled query/execute calls.
function withUtcSessions(pool) {
  const acquire = pool.getConnection.bind(pool);
  pool.getConnection = async () => {
    const connection = await acquire();
    try {
      await connection.query("SET SESSION time_zone = '+00:00'");
      return connection;
    } catch (error) {
      connection.destroy();
      throw error;
    }
  };
  for (const method of ['query', 'execute']) {
    pool[method] = async (...args) => {
      const connection = await pool.getConnection();
      try {
        return await connection[method](...args);
      } finally {
        connection.release();
      }
    };
  }
  return pool;
}

module.exports = { withUtcSessions };

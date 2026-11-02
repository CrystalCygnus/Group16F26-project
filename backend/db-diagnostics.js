// Never log error.message, sqlMessage, sql, stack, or connection configuration.
function safeDatabaseError(error) {
  return {
    code: typeof error?.code === 'string' && /^[A-Z0-9_]{1,80}$/.test(error.code)
      ? error.code : null,
    errno: Number.isInteger(error?.errno) ? error.errno : null,
    sqlState: typeof error?.sqlState === 'string' && /^[A-Z0-9]{5}$/.test(error.sqlState)
      ? error.sqlState : null,
  };
}

module.exports = { safeDatabaseError };

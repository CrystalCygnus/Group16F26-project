// Ends one session: sets revoked_at, after which the auth middleware answers 401 for its token.
// Resolves to true when this call revoked it, false when it was already revoked.
// Only the session behind the presented token is revoked; the same account stays signed
// in on any other device.
function createLogoutService({ getPool }) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function revokeSession(sessionId) {
    const [result] = await getPool().execute(
      'UPDATE sessions SET revoked_at = CURRENT_TIMESTAMP WHERE session_id = ? AND revoked_at IS NULL',
      [sessionId]
    );
    return result.affectedRows === 1;
  };
}

module.exports = { createLogoutService };

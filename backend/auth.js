const { TOKEN_PATTERN, hashSessionToken } = require('./session-token');
const { safeDatabaseError } = require('./db-diagnostics');

// A session is valid while it is not revoked and has not expired. The expiry check uses
// MySQL's own clock, the same clock that set expires_at at login.
const FIND_SESSION_SQL =
  'SELECT s.session_id, s.user_id, u.full_name, u.email, u.role ' +
  'FROM sessions s JOIN users u ON u.user_id = s.user_id ' +
  'WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > CURRENT_TIMESTAMP LIMIT 1';

function sendUnauthorized(res) {
  res.set('WWW-Authenticate', 'Bearer');
  // One message for a missing, malformed, unknown, expired or revoked token.
  return res.status(401).json({ error: 'Log in to continue.' });
}

// Express middleware. On success it sets req.auth = { sessionId, user: {userId, fullName, email, role} }
// and calls next(). Anything else is answered here and next() is not called.
function createAuthMiddleware({ getPool }) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function authenticate(req, res, next) {
    res.set('Cache-Control', 'no-store');
    const match = /^Bearer ([^\s]+)$/i.exec(req.get('authorization') || '');
    // The shape check also keeps arbitrary input from reaching the hash and the database.
    if (!match || !TOKEN_PATTERN.test(match[1])) return sendUnauthorized(res);

    let rows;
    try {
      [rows] = await getPool().execute(FIND_SESSION_SQL, [hashSessionToken(match[1])]);
    } catch (error) {
      // Never log the Authorization header, token, hash or SQL text.
      console.error('Authentication failed:', safeDatabaseError(error));
      return res.status(503).json({ error: 'Authentication is temporarily unavailable.' });
    }
    if (!rows.length) return sendUnauthorized(res);

    const row = rows[0];
    req.auth = {
      sessionId: row.session_id,
      user: { userId: row.user_id, fullName: row.full_name, email: row.email, role: row.role },
    };
    return next();
  };
}

// Use after the middleware above: app.get(path, authenticate, requireRole('Driver'), handler).
function requireRole(...roles) {
  return function roleGate(req, res, next) {
    if (roles.includes(req.auth?.user?.role)) return next();
    return res.status(403).json({ error: 'Your account cannot use this feature.' });
  };
}

module.exports = { createAuthMiddleware, requireRole };

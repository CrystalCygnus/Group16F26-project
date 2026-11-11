const crypto = require('node:crypto');

// How long a session stays valid after login. The database enforces it (sessions.expires_at).
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

// 32 random bytes encoded as base64url: always exactly 43 characters.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function generateSessionToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// Only this digest is stored (sessions.token_hash), the same convention as parent
// invitations. A leaked database therefore does not leak usable session tokens.
function hashSessionToken(token) {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

module.exports = { SESSION_TTL_SECONDS, TOKEN_PATTERN, generateSessionToken, hashSessionToken };

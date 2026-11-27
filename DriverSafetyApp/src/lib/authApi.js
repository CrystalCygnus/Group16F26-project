const { requestJson } = require('./http');
const { isValidUser } = require('./session');

// Asks GET /api/me whether a stored token still works. Never throws. Resolves to
//   { status: 'ok', user }   the token is valid; user is the current account (role included)
//   { status: 'invalid' }    the server rejected the token (expired, revoked or unknown)
//   { status: 'unavailable' } no answer (offline, timeout, server error): keep the stored session
async function fetchCurrentUser(token, { baseUrl, fetchImpl, timeoutMs = 8000 } = {}) {
  const result = await requestJson({ url: `${baseUrl}/api/me`, token, fetchImpl, timeoutMs });
  if (result.networkError) return { status: 'unavailable' };
  if (result.status === 200 && isValidUser(result.body?.user)) return { status: 'ok', user: result.body.user };
  if (result.status === 401) return { status: 'invalid' };
  return { status: 'unavailable' };
}

// Tells the server to revoke the session behind this token (POST /api/logout). Never throws.
// Resolves to true when the token is no longer usable on the server: it was revoked just now (204)
// or was already rejected (401). False means the server could not be reached or failed, so
// the token may still be valid there until it expires.
async function revokeSession(token, { baseUrl, fetchImpl, timeoutMs = 8000 } = {}) {
  const result = await requestJson({ method: 'POST', url: `${baseUrl}/api/logout`, token, fetchImpl, timeoutMs });
  if (result.networkError) return false;
  return result.status === 204 || result.status === 401;
}

module.exports = { fetchCurrentUser, revokeSession };

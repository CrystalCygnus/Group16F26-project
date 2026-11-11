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

module.exports = { fetchCurrentUser };

const { normalizeEmail } = require('./registration');
const { requestJson } = require('./http');

// Log in only needs both fields to be present and the email to look like one. Password
// length rules belong to registration: an older account must still be able to log in.
// Returns { field: message }; an empty object means the form can be sent.
function validateLoginForm(values = {}) {
  const fields = {};

  const email = normalizeEmail(values.email);
  if (!email) fields.email = 'Email is required.';
  else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fields.email = 'Enter a valid email address.';

  if (!String(values.password ?? '')) fields.password = 'Password is required.';

  return fields;
}

const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';
const GENERIC_FAILURE = 'Log in is temporarily unavailable. Please try again.';
// One message for "no such account" and "wrong password": it must not reveal which emails exist.
const BAD_CREDENTIALS = 'Incorrect email or password.';

// Sends the credentials to POST /api/login. Never throws: always resolves to
//   { ok: true, token, expiresInSeconds, user }  or  { ok: false, fields, message }.
async function submitLogin(values, { baseUrl, fetchImpl, timeoutMs } = {}) {
  const result = await requestJson({
    method: 'POST',
    url: `${baseUrl}/api/login`,
    body: { email: normalizeEmail(values.email), password: String(values.password ?? '') },
    fetchImpl,
    timeoutMs,
  });

  if (result.networkError) return { ok: false, fields: {}, message: NETWORK_FAILURE };

  const { status, body } = result;
  if (status === 200 && typeof body?.token === 'string' && body.token && body.user) {
    return { ok: true, token: body.token, expiresInSeconds: body.expiresInSeconds ?? null, user: body.user };
  }
  if (status === 400) {
    return {
      ok: false,
      fields: body?.fields && typeof body.fields === 'object' ? body.fields : {},
      message: body?.error || 'Please correct the highlighted fields.',
    };
  }
  if (status === 401) return { ok: false, fields: {}, message: BAD_CREDENTIALS };
  return { ok: false, fields: {}, message: GENERIC_FAILURE };
}

module.exports = { validateLoginForm, submitLogin };

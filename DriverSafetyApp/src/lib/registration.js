const { ROLES } = require('./roles');

// These rules mirror backend/registration.js. The server stays the authority; this
// copy only gives immediate feedback before a request is sent.
const FULL_NAME_MAX = 100;
const EMAIL_MAX = 254;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

// Same normalisation as the server: trimmed and lower-cased.
function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

// Returns an object of { field: message }. An empty object means the form is valid.
function validateRegistrationForm(values = {}) {
  const fields = {};

  const fullName = String(values.fullName ?? '').trim();
  if (!fullName) fields.fullName = 'Full name is required.';
  else if (fullName.length > FULL_NAME_MAX) {
    fields.fullName = `Full name must be at most ${FULL_NAME_MAX} characters.`;
  }

  const email = normalizeEmail(values.email);
  if (!email) fields.email = 'Email is required.';
  else if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fields.email = 'Enter a valid email address.';
  }

  const password = String(values.password ?? '');
  if (!password) fields.password = 'Password is required.';
  else if (password.length < PASSWORD_MIN) {
    fields.password = `Password must be at least ${PASSWORD_MIN} characters.`;
  } else if (password.length > PASSWORD_MAX) {
    fields.password = `Password must be at most ${PASSWORD_MAX} characters.`;
  } else if (!password.trim()) fields.password = 'Password cannot be only spaces.';

  if (!values.role) fields.role = 'Choose a role.';
  else if (!ROLES.some((role) => role.value === values.role)) fields.role = 'Choose a valid role.';

  return fields;
}

const GENERIC_FAILURE = 'Registration is temporarily unavailable. Please try again.';
const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';

// Sends the registration. Never throws: always resolves to
//   { ok: true, user }  or  { ok: false, fields, message }.
async function submitRegistration(values, { baseUrl, fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  const payload = {
    fullName: String(values.fullName ?? '').trim(),
    email: normalizeEmail(values.email),
    password: String(values.password ?? ''),
    role: values.role,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(`${baseUrl}/api/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch {
    return { ok: false, fields: {}, message: NETWORK_FAILURE };
  } finally {
    clearTimeout(timer);
  }

  let body = null;
  try {
    body = await response.json();
  } catch {
    // A non-JSON body (proxy error page, etc.) is handled by the status checks below.
  }

  if (response.status === 201 && body?.user) return { ok: true, user: body.user };
  if (response.status === 400) {
    return {
      ok: false,
      fields: body?.fields && typeof body.fields === 'object' ? body.fields : {},
      message: body?.error || 'Please correct the highlighted fields.',
    };
  }
  if (response.status === 409) {
    const message = body?.error || 'An account with this email already exists.';
    return { ok: false, fields: { email: message }, message };
  }
  return { ok: false, fields: {}, message: GENERIC_FAILURE };
}

module.exports = { validateRegistrationForm, submitRegistration, normalizeEmail };

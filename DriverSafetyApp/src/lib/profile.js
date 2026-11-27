const { requestJson } = require('./http');
const { normalizeEmail } = require('./registration');

// These rules mirror backend/registration.js (the server stays the authority); this copy
// only gives immediate feedback before a request is sent.
const FULL_NAME_MAX = 100;
const EMAIL_MAX = 254;
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

// Compares the form with the saved account and decides what would be sent.
//   values:   { fullName, email, currentPassword, newPassword, confirmPassword } (text fields)
//   original: { fullName, email } as saved now
// Resolves to { ok: true, changes } where changes holds only what differs:
//   { fullName?, email?, newPassword?, currentPassword? }
// or { ok: false, fields } with one message per problem field. { ok: true, changes: {} } means
// nothing to save.
// The current password is only asked for when the email or the password changes, the two
// edits that would let someone with a stolen session take the account over.
function prepareProfileUpdate(values = {}, original = {}) {
  const fields = {};
  const changes = {};

  const fullName = String(values.fullName ?? '').trim();
  if (!fullName) fields.fullName = 'Full name is required.';
  else if (fullName.length > FULL_NAME_MAX) {
    fields.fullName = `Full name must be at most ${FULL_NAME_MAX} characters.`;
  } else if (fullName !== String(original.fullName ?? '').trim()) {
    changes.fullName = fullName;
  }

  const email = normalizeEmail(values.email);
  if (!email) fields.email = 'Email is required.';
  else if (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    fields.email = 'Enter a valid email address.';
  } else if (email !== normalizeEmail(original.email)) {
    changes.email = email;
  }

  const newPassword = String(values.newPassword ?? '');
  const confirmPassword = String(values.confirmPassword ?? '');
  if (newPassword) {
    if (newPassword.length < PASSWORD_MIN) {
      fields.newPassword = `Password must be at least ${PASSWORD_MIN} characters.`;
    } else if (newPassword.length > PASSWORD_MAX) {
      fields.newPassword = `Password must be at most ${PASSWORD_MAX} characters.`;
    } else if (!newPassword.trim()) {
      fields.newPassword = 'Password cannot be only spaces.';
    } else if (confirmPassword !== newPassword) {
      fields.confirmPassword = 'The passwords do not match.';
    } else {
      changes.newPassword = newPassword;
    }
  } else if (confirmPassword) {
    fields.newPassword = 'Enter the new password first.';
  }

  const currentPassword = String(values.currentPassword ?? '');
  if ((changes.email || changes.newPassword) && !fields.email && !fields.newPassword) {
    if (!currentPassword) fields.currentPassword = 'Enter your current password to change your email or password.';
    else changes.currentPassword = currentPassword;
  }

  if (Object.keys(fields).length) return { ok: false, fields };
  return { ok: true, changes };
}

const GENERIC_FAILURE = 'Saving your profile is temporarily unavailable. Please try again.';
const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';

// Sends the changes to PATCH /api/me. Never throws: always resolves to
//   { ok: true, user }                              the account as saved (role included)
//   { ok: false, fields, message }                  show the field messages, or message when there are none
//   { ok: false, unauthorized: true, message }      the session is no longer valid
async function submitProfileUpdate(changes, { token, baseUrl, fetchImpl, timeoutMs = 10000 } = {}) {
  const result = await requestJson({ method: 'PATCH', url: `${baseUrl}/api/me`, body: changes, token, fetchImpl, timeoutMs });
  if (result.networkError) return { ok: false, fields: {}, message: NETWORK_FAILURE };

  const { status, body } = result;
  if (status === 200 && body?.user) return { ok: true, user: body.user };
  if (status === 400) {
    return {
      ok: false,
      fields: body?.fields && typeof body.fields === 'object' ? body.fields : {},
      message: body?.error || 'Please correct the highlighted fields.',
    };
  }
  if (status === 409) {
    const message = body?.error || 'An account with this email already exists.';
    return { ok: false, fields: { email: message }, message };
  }
  if (status === 401) return { ok: false, fields: {}, unauthorized: true, message: 'Your session has ended. Log in again.' };
  return { ok: false, fields: {}, message: GENERIC_FAILURE };
}

module.exports = { prepareProfileUpdate, submitProfileUpdate };

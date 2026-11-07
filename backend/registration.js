// Roles are stored as free text in Users.role. Other modules compare against the
// exact strings 'Driver' and 'Parent', so only these canonical values are accepted.
const ROLES = Object.freeze(['Driver']);

const FULL_NAME_MAX = 100;   // Users.full_name VARCHAR(100)
const EMAIL_MAX = 254;       // practical limit; Users.email is VARCHAR(255)
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

function apiError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status }, extra);
}

function normalizeEmail(value) {
  return value.trim();
}

// Collects every problem so the form can show them all at once.
function validateRegistration(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fields = {};

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  if (!fullName) fields.fullName = 'Full name is required.';
  else if (fullName.length > FULL_NAME_MAX) {
    fields.fullName = `Full name must be at most ${FULL_NAME_MAX} characters.`;
  }

  let email = '';
  if (typeof body.email !== 'string' || !body.email.trim()) {
    fields.email = 'Email is required.';
  } else {
    email = normalizeEmail(body.email);
    // Practical validation, not RFC mailbox parsing (same approach as invitations).
    if (
      email.length > EMAIL_MAX || /[\u0000-\u001f\u007f]/.test(email) ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ) {
      fields.email = 'Enter a valid email address.';
    }
  }

  const password = body.password;
  if (typeof password !== 'string' || !password) {
    fields.password = 'Password is required.';
  } else if (password.length < PASSWORD_MIN) {
    fields.password = `Password must be at least ${PASSWORD_MIN} characters.`;
  } else if (password.length > PASSWORD_MAX) {
    fields.password = `Password must be at most ${PASSWORD_MAX} characters.`;
  } else if (!password.trim()) {
    fields.password = 'Password cannot be only spaces.';
  }

  const role = body.role;
  if (typeof role !== 'string' || !role) fields.role = 'Choose a role.';
  else if (!ROLES.includes(role)) fields.role = `Role must be one of: ${ROLES.join(', ')}.`;

  if (Object.keys(fields).length) {
    throw apiError(400, 'Please correct the highlighted fields.', { fields });
  }
  return { fullName, email, password, role };
}

function createRegistrationService({ getPool }) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function registerUser(input) {
    const { email } = validateRegistration(input);

    // Duplicate-email check. Parameterised, and only the email is read.
    const [existing] = await getPool().execute(
      'SELECT user_id FROM users WHERE email = ? LIMIT 1', [email]
    );
    if (existing.length) throw apiError(409, 'An account with this email already exists.');

    // Task 3 hashes the password and saves the user. Until then the request is
    // fully validated but nothing is stored.
    throw apiError(501, 'Account creation is not available yet.');
  };
}

module.exports = { createRegistrationService, validateRegistration, ROLES };

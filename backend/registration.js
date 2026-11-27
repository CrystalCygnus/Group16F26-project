const { hashPassword: defaultHashPassword } = require('./password');

// Roles are stored as free text in Users.role. Other modules compare against the
// exact strings 'Driver' and 'Parent', so only these canonical values are accepted.
const ROLES = Object.freeze(['Driver', 'Parent']);

const FULL_NAME_MAX = 100;   // Users.full_name VARCHAR(100)
const EMAIL_MAX = 254;       // practical limit; Users.email is VARCHAR(255)
const PASSWORD_MIN = 8;
const PASSWORD_MAX = 128;

function apiError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status }, extra);
}

// Stored emails are always trimmed and lower-cased. Parent invitations look accounts up
// by the lower-cased address (parent-invitations.js), so a Parent who registers as
// "Mum@Example.com " must be saved as "mum@example.com" to be found.
function normalizeEmail(value) {
  return value.trim().toLowerCase();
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

function createRegistrationService({ getPool, hashPassword = defaultHashPassword }) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function registerUser(input) {
    const { fullName, email, password, role } = validateRegistration(input);
    // Hash before touching the database; the plaintext never leaves this function.
    const passwordHash = await hashPassword(password);
    try {
      const [result] = await getPool().execute(
        'INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)',
        [fullName, email, passwordHash, role]
      );
      return { user: { userId: result.insertId, fullName, email, role } };
    } catch (error) {
      // The UNIQUE index on Users.email is the authority: it is atomic, so two
      // simultaneous registrations cannot both succeed (a SELECT-then-INSERT could).
      if (error?.code === 'ER_DUP_ENTRY' || error?.errno === 1062) {
        throw apiError(409, 'An account with this email already exists.');
      }
      throw error;
    }
  };
}

module.exports = { createRegistrationService, validateRegistration, ROLES };

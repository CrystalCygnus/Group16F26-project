const { hashPassword: defaultHashPassword, verifyPassword: defaultVerifyPassword } = require('./password');
const { apiError, normalizeEmail, checkFullName, checkEmail, checkPassword, PASSWORD_MAX } = require('./registration');

const CURRENT_PASSWORD_REQUIRED = 'Enter your current password to change your email or password.';
const CURRENT_PASSWORD_WRONG = 'Current password is incorrect.';

const has = (body, key) => Object.hasOwn(body, key) && body[key] !== undefined;

// Checks the request body of PATCH /api/me. Only fullName, email, newPassword and currentPassword
// are read: anything else (role, userId, ...) is ignored, so an account cannot change its role or id
// through this endpoint. Resolves to what was asked for; a problem throws a 400 listing every field.
function validateProfileUpdate(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fields = {};
  const wanted = {};

  if (has(body, 'fullName')) {
    const result = checkFullName(body.fullName);
    if (result.error) fields.fullName = result.error; else wanted.fullName = result.value;
  }
  if (has(body, 'email')) {
    const result = checkEmail(body.email);
    if (result.error) fields.email = result.error; else wanted.email = result.value;
  }
  if (has(body, 'newPassword')) {
    const result = checkPassword(body.newPassword);
    if (result.error) fields.newPassword = result.error; else wanted.newPassword = result.value;
  }
  if (has(body, 'currentPassword') && typeof body.currentPassword !== 'string') {
    fields.currentPassword = CURRENT_PASSWORD_WRONG;
  }

  if (!has(body, 'fullName') && !has(body, 'email') && !has(body, 'newPassword')) {
    throw apiError(400, 'Send at least one of fullName, email or newPassword.', { fields });
  }
  if (Object.keys(fields).length) throw apiError(400, 'Please correct the highlighted fields.', { fields });
  return { wanted, currentPassword: has(body, 'currentPassword') ? body.currentPassword : '' };
}

// Updates the signed-in account (authUser comes from the auth middleware, never from the body).
// Resolves to { user: { userId, fullName, email, role } } as saved, or throws an error with
// status 400 (fields), 409 (email taken) or anything else for a database failure.
function createProfileService({ getPool, hashPassword = defaultHashPassword, verifyPassword = defaultVerifyPassword }) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function updateProfile(authUser, input) {
    const { wanted, currentPassword } = validateProfileUpdate(input);

    // Same values as now are not changes: they do not need the password and cost no write.
    const changes = {};
    if (wanted.fullName !== undefined && wanted.fullName !== authUser.fullName) changes.fullName = wanted.fullName;
    if (wanted.email !== undefined && wanted.email !== normalizeEmail(authUser.email)) changes.email = wanted.email;
    if (wanted.newPassword !== undefined) changes.newPassword = wanted.newPassword;

    // Someone holding a stolen session token must not be able to take the account over, so the
    // two changes that would do that (the email, which password reset would use, and the
    // password) also need the current password.
    if (changes.email !== undefined || changes.newPassword !== undefined) {
      if (!currentPassword) {
        throw apiError(400, 'Please correct the highlighted fields.', { fields: { currentPassword: CURRENT_PASSWORD_REQUIRED } });
      }
      const [rows] = await getPool().execute('SELECT password_hash FROM users WHERE user_id = ? LIMIT 1', [authUser.userId]);
      // Longer than any password the app accepts: cannot be right, and is not worth hashing.
      const correct = currentPassword.length <= PASSWORD_MAX &&
        await verifyPassword(currentPassword, rows[0]?.password_hash);
      if (!correct) {
        throw apiError(400, 'Please correct the highlighted fields.', { fields: { currentPassword: CURRENT_PASSWORD_WRONG } });
      }
    }

    if (Object.keys(changes).length) {
      // Column names come from this fixed list, values only ever through placeholders.
      const assignments = [];
      const params = [];
      if (changes.fullName !== undefined) { assignments.push('full_name = ?'); params.push(changes.fullName); }
      if (changes.email !== undefined) { assignments.push('email = ?'); params.push(changes.email); }
      if (changes.newPassword !== undefined) {
        // Hash before touching the database; the plaintext never leaves this function.
        assignments.push('password_hash = ?');
        params.push(await hashPassword(changes.newPassword));
      }
      try {
        await getPool().execute(`UPDATE users SET ${assignments.join(', ')} WHERE user_id = ?`, [...params, authUser.userId]);
      } catch (error) {
        // The UNIQUE index on Users.email is the authority, as at registration: it is atomic, so
        // two accounts cannot end up with the same address even if both change at once.
        if (error?.code === 'ER_DUP_ENTRY' || error?.errno === 1062) {
          throw apiError(409, 'An account with this email already exists.');
        }
        throw error;
      }
    }

    return {
      user: {
        userId: authUser.userId,
        fullName: changes.fullName ?? authUser.fullName,
        email: changes.email ?? authUser.email,
        role: authUser.role,
      },
    };
  };
}

module.exports = { createProfileService, validateProfileUpdate };

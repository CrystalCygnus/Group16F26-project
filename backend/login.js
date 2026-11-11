const crypto = require('node:crypto');
const { hashPassword, verifyPassword: defaultVerifyPassword } = require('./password');
const {
  SESSION_TTL_SECONDS, TOKEN_PATTERN, generateSessionToken, hashSessionToken,
} = require('./session-token');

const EMAIL_MAX = 254;
const PASSWORD_MAX = 128; // the registration limit: a longer password can never match

function apiError(status, message, extra = {}) {
  return Object.assign(new Error(message), { status }, extra);
}

// Same normalisation as registration, so "Alex@Example.com " finds the stored account.
function validateLogin(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const fields = {};

  let email = '';
  if (typeof body.email !== 'string' || !body.email.trim()) {
    fields.email = 'Email is required.';
  } else {
    email = body.email.trim().toLowerCase();
    if (email.length > EMAIL_MAX) fields.email = 'Enter a valid email address.';
  }

  const password = body.password;
  if (typeof password !== 'string' || !password) fields.password = 'Password is required.';

  if (Object.keys(fields).length) {
    throw apiError(400, 'Please correct the highlighted fields.', { fields });
  }
  return { email, password };
}

// Hash of a random password, computed once. When the email is unknown the request still
// pays for one scrypt verification, so response time does not reveal which emails exist.
let decoyHash;
function getDecoyHash() {
  decoyHash ||= hashPassword(crypto.randomBytes(16).toString('hex'));
  return decoyHash;
}

function createLoginService({
  getPool,
  verifyPassword = defaultVerifyPassword,
  tokenFactory = generateSessionToken,
  ttlSeconds = SESSION_TTL_SECONDS,
}) {
  if (typeof getPool !== 'function') throw new TypeError('getPool must be a function.');

  return async function login(input) {
    const { email, password } = validateLogin(input);
    const pool = getPool();

    // Parameterised. The email column has a UNIQUE index, so at most one row matches.
    const [rows] = await pool.execute(
      'SELECT user_id, full_name, email, password_hash, role FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const user = rows[0];

    const storedHash = user ? user.password_hash : await getDecoyHash();
    const passwordMatches = password.length <= PASSWORD_MAX
      ? await verifyPassword(password, storedHash)
      : false;
    // One answer for "no such account" and "wrong password" (and the seed file's
    // DISABLED_LOCAL_TEST_ACCOUNT placeholder, which never verifies).
    if (!user || !passwordMatches) throw apiError(401, 'Incorrect email or password.');

    const token = tokenFactory();
    if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
      throw Object.assign(new Error('Session token generation failed.'), { code: 'TOKEN_GENERATION_FAILED' });
    }

    // Expiry is computed by the database from its own clock, so the Node and MySQL
    // servers cannot disagree about time zones. Only the token's hash is stored.
    await pool.execute(
      'INSERT INTO sessions (user_id, token_hash, expires_at) ' +
      'VALUES (?, ?, DATE_ADD(CURRENT_TIMESTAMP, INTERVAL ? SECOND))',
      [user.user_id, hashSessionToken(token), ttlSeconds]
    );

    return {
      token,
      expiresInSeconds: ttlSeconds,
      user: { userId: user.user_id, fullName: user.full_name, email: user.email, role: user.role },
    };
  };
}

module.exports = { createLoginService, validateLogin };

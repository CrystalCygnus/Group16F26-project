const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

// scrypt with a per-password random salt. Parameters follow OWASP's guidance for
// scrypt (N=2^15, r=8, p=3) and are stored inside every hash, so they can be
// raised later without invalidating existing accounts.
const SCRYPT = Object.freeze({ N: 32768, r: 8, p: 3, keyLength: 64, saltLength: 16 });
const MAX_MEMORY_BYTES = 64 * 1024 * 1024; // 128 * N * r = 32 MiB, plus headroom.
const PREFIX = 'scrypt';

// Stored format: scrypt$N$r$p$<salt base64>$<hash base64>  (well under VARCHAR(255)).
async function hashPassword(password) {
  if (typeof password !== 'string' || password.length === 0) {
    throw new TypeError('password must be a non-empty string.');
  }
  const salt = crypto.randomBytes(SCRYPT.saltLength);
  const derived = await scrypt(password.normalize('NFKC'), salt, SCRYPT.keyLength, {
    N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, maxmem: MAX_MEMORY_BYTES,
  });
  return [PREFIX, SCRYPT.N, SCRYPT.r, SCRYPT.p,
    salt.toString('base64'), derived.toString('base64')].join('$');
}

// For the future login endpoint. Malformed values (including the
// seed file's DISABLED_LOCAL_TEST_ACCOUNT placeholder) never verify.
async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== PREFIX) return false;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every(Number.isSafeInteger) || N < 2 || r < 1 || p < 1) return false;
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (!salt.length || !expected.length) return false;
  let actual;
  try {
    actual = await scrypt(password.normalize('NFKC'), salt, expected.length, {
      N, r, p, maxmem: MAX_MEMORY_BYTES,
    });
  } catch {
    return false;
  }
  return crypto.timingSafeEqual(actual, expected);
}

module.exports = { hashPassword, verifyPassword };

// UC-12 location consent: every Allow or Decline is saved as a new row so the
// history is kept, and the most recent row is the Driver's current decision.

const CONSENT_TYPES = Object.freeze(['location']);

function apiError(status, message) {
  return Object.assign(new Error(message), { status });
}

function validDriverId(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 4294967295;
}

function validateConsentInput(input) {
  const body = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const { driverId, consentType, consentGiven } = body;
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  if (!CONSENT_TYPES.includes(consentType)) {
    throw apiError(400, `consentType must be one of: ${CONSENT_TYPES.join(', ')}.`);
  }
  if (typeof consentGiven !== 'boolean') throw apiError(400, 'consentGiven must be true or false.');
  return { driverId, consentType, consentGiven };
}

async function requireDriver(pool, driverId) {
  const [users] = await pool.execute('SELECT user_id, role FROM users WHERE user_id = ?', [driverId]);
  if (!users.length) throw apiError(404, 'Driver not found.');
  if (users[0].role !== 'Driver') throw apiError(422, 'User is not a Driver.');
}

// Saves one Allow (true) or Decline (false) decision.
async function recordConsent(pool, input) {
  const { driverId, consentType, consentGiven } = validateConsentInput(input);
  await requireDriver(pool, driverId);
  const [result] = await pool.execute(
    'INSERT INTO consentrecords (driver_id, consent_type, consent_given) VALUES (?, ?, ?)',
    [driverId, consentType, consentGiven ? 1 : 0]
  );
  return { consentId: result.insertId, driverId, consentType, consentGiven };
}

// Returns the Driver's most recent decision, or null if they have never answered.
async function getLatestConsent(pool, driverId, consentType) {
  if (!validDriverId(driverId)) throw apiError(400, 'driverId must be a positive integer.');
  if (!CONSENT_TYPES.includes(consentType)) {
    throw apiError(400, `consentType must be one of: ${CONSENT_TYPES.join(', ')}.`);
  }
  const [rows] = await pool.execute(
    `SELECT consent_id, consent_given, recorded_at FROM consentrecords
     WHERE driver_id = ? AND consent_type = ?
     ORDER BY recorded_at DESC, consent_id DESC LIMIT 1`,
    [driverId, consentType]
  );
  if (!rows.length) return null;
  return {
    consentId: rows[0].consent_id,
    consentGiven: rows[0].consent_given === 1,
    recordedAt: rows[0].recorded_at,
  };
}

module.exports = { CONSENT_TYPES, recordConsent, getLatestConsent, validateConsentInput };

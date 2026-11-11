// UC-12 consent calls to the backend. Never throws: every call resolves to
// { ok: true, ... } or { ok: false, message }.
const TIMEOUT_MS = 8000;
const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';
const SERVER_FAILURE = 'Consent could not be saved. Please try again.';

async function request(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { ...options, signal: controller.signal });
    const body = await response.json().catch(() => null);
    return { response, body };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Returns { ok: true, consentGiven } where consentGiven is true, false,
// or null if the Driver has never answered.
export async function fetchLatestConsent(baseUrl, driverId) {
  const result = await request(
    `${baseUrl}/api/consents/latest?driverId=${encodeURIComponent(driverId)}&consentType=location`,
    { headers: { Accept: 'application/json' } }
  );
  if (!result) return { ok: false, message: NETWORK_FAILURE };
  if (!result.response.ok) return { ok: false, message: result.body?.error || SERVER_FAILURE };
  return { ok: true, consentGiven: result.body?.consent ? result.body.consent.consentGiven : null };
}

// Saves the Driver's Allow (true) or Decline (false).
export async function saveConsent(baseUrl, driverId, consentGiven) {
  const result = await request(`${baseUrl}/api/consents`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ driverId, consentType: 'location', consentGiven }),
  });
  if (!result) return { ok: false, message: NETWORK_FAILURE };
  if (result.response.status !== 201) return { ok: false, message: result.body?.error || SERVER_FAILURE };
  return { ok: true };
}

// UC-12 consent calls to the backend, sent as the signed-in Driver (Bearer token).
// Never throws: every call resolves to { ok: true, ... } or { ok: false, message }.
import { requestJson } from './http';

const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';
const SIGNED_OUT = 'Your session has ended. Please log in again.';
const SERVER_FAILURE = 'Consent could not be saved. Please try again.';

function failure(result) {
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  return { ok: false, message: result.body?.error || SERVER_FAILURE };
}

// Returns { ok: true, consentGiven } where consentGiven is true, false,
// or null if the Driver has never answered.
export async function fetchLatestConsent(baseUrl, token) {
  const result = await requestJson({ url: `${baseUrl}/api/consents/latest?consentType=location`, token, timeoutMs: 8000 });
  if (result.status !== 200) return failure(result);
  return { ok: true, consentGiven: result.body?.consent ? result.body.consent.consentGiven : null };
}

// Saves the Driver's Allow (true) or Decline (false).
export async function saveConsent(baseUrl, token, consentGiven) {
  const result = await requestJson({
    method: 'POST',
    url: `${baseUrl}/api/consents`,
    token,
    body: { consentType: 'location', consentGiven },
    timeoutMs: 8000,
  });
  if (result.status !== 201) return failure(result);
  return { ok: true };
}

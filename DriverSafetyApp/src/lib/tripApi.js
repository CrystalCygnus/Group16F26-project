// UC-2 trip calls to the backend, sent as the signed-in Driver (Bearer token).
// Never throws: every call resolves to { ok: true, ... } or { ok: false, message }.
import { requestJson } from './http';

const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';
const SIGNED_OUT = 'Your session has ended. Please log in again.';
const SERVER_FAILURE = 'The trip could not be started. Please try again.';

// AB#85: creates the trip on the server (status InProgress, start time) and
// returns { ok: true, tripId, startTime } so the app can attach the trip data to it later.
export async function createTrip(baseUrl, token) {
  const result = await requestJson({ method: 'POST', url: `${baseUrl}/api/trips`, token, body: {}, timeoutMs: 8000 });
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  if (result.status !== 201 || !result.body?.trip) {
    return { ok: false, message: result.body?.error || SERVER_FAILURE };
  }
  const { tripId, startTime } = result.body.trip;
  return { ok: true, tripId, startTime: new Date(startTime) };
}

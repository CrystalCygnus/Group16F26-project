// UC-2 trip calls to the backend, sent as the signed-in Driver (Bearer token).
// Never throws: every call resolves to { ok: true, ... } or { ok: false, message }.
const { requestJson } = require('./http');

const NETWORK_FAILURE = 'Could not reach the server. Check your connection and try again.';
const SIGNED_OUT = 'Your session has ended. Please log in again.';
const SERVER_FAILURE = 'The trip could not be started. Please try again.';

// AB#85: creates the trip on the server (status InProgress, start time) and
// returns { ok: true, tripId, startTime } so the app can attach the trip data to it later.
async function createTrip(baseUrl, token) {
  const result = await requestJson({ method: 'POST', url: `${baseUrl}/api/trips`, token, body: {}, timeoutMs: 8000 });
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  if (result.status !== 201 || !result.body?.trip) {
    return { ok: false, message: result.body?.error || SERVER_FAILURE };
  }
  const { tripId, startTime } = result.body.trip;
  return { ok: true, tripId, startTime: new Date(startTime) };
}

// UC-11 View Trip History (AB#52): the signed-in Driver's completed trips, newest first.
// Resolves to { ok: true, trips } where each trip is
// { tripId, startTime: Date, durationSeconds, distanceKm, score (null if not scored yet) }.
async function fetchTripHistory(baseUrl, token) {
  const result = await requestJson({ url: `${baseUrl}/api/trips`, token, timeoutMs: 8000 });
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  if (result.status !== 200 || !Array.isArray(result.body?.trips)) {
    return { ok: false, message: result.body?.error || 'Trip history could not be loaded. Please try again.' };
  }
  return { ok: true, trips: result.body.trips.map((t) => ({ ...t, startTime: new Date(t.startTime) })) };
}

// UC-11 Trip Details: one of the signed-in Driver's completed trips.
// Resolves to { ok: true, trip } with startTime and endTime as Dates.
async function fetchTripDetails(baseUrl, token, tripId) {
  const result = await requestJson({ url: `${baseUrl}/api/trips/${encodeURIComponent(tripId)}`, token, timeoutMs: 8000 });
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  if (result.status !== 200 || !result.body?.trip) {
    return { ok: false, message: result.body?.error || 'Trip details could not be loaded. Please try again.' };
  }
  const t = result.body.trip;
  return { ok: true, trip: { ...t, startTime: new Date(t.startTime), endTime: new Date(t.endTime) } };
}

// UC-3 End Trip (US-11): sends the trip's samples. The server saves them and only then
// marks the trip Completed (NFR-4). If the response is lost, the server may already
// have completed the trip. Retrying with the same trip ID is safe in either case.
async function endTripOnServer(baseUrl, token, tripId, samples) {
  const result = await requestJson({
    method: 'POST',
    url: `${baseUrl}/api/trips/${encodeURIComponent(tripId)}/end`,
    token,
    body: { samples },
    timeoutMs: 20000,
  });
  if (result.networkError) return { ok: false, message: NETWORK_FAILURE };
  if (result.status === 401) return { ok: false, message: SIGNED_OUT };
  if (result.status !== 200 || result.body?.trip?.tripId !== tripId
    || !['Completed', 'Cancelled'].includes(result.body?.trip?.status)) {
    return { ok: false, message: result.body?.error || 'The trip could not be saved. Please try again.' };
  }
  return { ok: true, status: result.body.trip.status };
}

module.exports = { createTrip, fetchTripHistory, fetchTripDetails, endTripOnServer };

const { requestJson } = require('./http');

async function vehicleRequest(baseUrl, token, vehicleId) {
  const linking = vehicleId !== undefined;
  const result = await requestJson({
    url: `${baseUrl}/api/me/${linking ? 'vehicle-links' : 'vehicles'}`,
    method: linking ? 'POST' : 'GET',
    token,
    body: linking ? { vehicleId } : undefined,
    timeoutMs: 8000,
  });
  if (result.networkError) return { ok: false, message: 'Could not reach the server. Check your connection and try again.' };
  if (result.status === 401) return { ok: false, message: 'Your session has ended. Please log in again.' };
  if (linking && result.status === 201 && result.body?.link) return { ok: true, link: result.body.link };
  if (!linking && result.status === 200 && Array.isArray(result.body?.vehicles)) return { ok: true, vehicles: result.body.vehicles };
  return { ok: false, message: result.body?.error || 'Vehicles could not be updated. Please try again.' };
}

module.exports = {
  fetchVehicles: (baseUrl, token) => vehicleRequest(baseUrl, token),
  linkVehicle: (baseUrl, token, vehicleId) => vehicleRequest(baseUrl, token, vehicleId),
};

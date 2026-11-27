// Small JSON-over-HTTP helper shared by the login, session and logout clients.
// It never throws: a network failure or timeout resolves to { networkError: true },
// anything else to { status, body } (body is null when the response is not JSON,
// for example a 204 or a proxy's HTML error page).
async function requestJson({ method = 'GET', url, body, token, fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;

  let response;
  try {
    response = await fetchImpl(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
  } catch {
    return { networkError: true };
  } finally {
    clearTimeout(timer);
  }

  let parsed = null;
  try {
    parsed = await response.json();
  } catch {
    // Not JSON: handled by the caller through the status code.
  }
  return { status: response.status, body: parsed };
}

module.exports = { requestJson };

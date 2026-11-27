// Small API client for the dashboard. Every call returns { ok, status, data }; a 401 calls onUnauthorized
// (the dashboard logs out, FR-TA-03). Error bodies carry { error, code } (backend SEC-09).

export function createApi({ baseUrl, getToken, onUnauthorized = () => {}, fetchImpl = (...a) => fetch(...a) }) {
  async function request(method, path, body) {
    const headers = {};
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchImpl(`${baseUrl}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    } catch {
      return { ok: false, status: 0, data: { error: 'Network error: the backend is not reachable' } };
    }
    if (res.status === 401 && token) onUnauthorized();
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    return { ok: res.ok, status: res.status, data };
  }
  return {
    get: (path) => request('GET', path),
    post: (path, body) => request('POST', path, body),
    patch: (path, body) => request('PATCH', path, body),
    put: (path, body) => request('PUT', path, body),
    delete: (path) => request('DELETE', path),
  };
}

// Message for a failed action (FR-TM-07).
export function errorMessage(result, fallback) {
  return (result && result.data && result.data.error) || fallback;
}

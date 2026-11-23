'use strict';
// Backend communication (design class: ApiClient). fetch wrapper: base URL, bearer token, timeout and error
// classification. The token is held in memory only and never logged or written to disk (PRIV-05).
//   retryable      network error, timeout, 5xx, 429 (Retry-After honoured)
//   auth           401 (INVALID_CREDENTIALS, REVOKED with close_reason, TOKEN_EXPIRED, ...)
//   no_active_lab  403 NO_ACTIVE_LAB (with next_lab)
//   fatal          any other status (e.g. 400, 413): retrying the same request cannot succeed

class ApiError extends Error {
  constructor(kind, message, { status = null, code = null, body = null, retryAfterMs = null } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.body = body;
    this.retryAfterMs = retryAfterMs;
  }
}

function retryAfterMs(header) {
  if (!header) return null;
  const s = Number(header);
  return Number.isFinite(s) && s >= 0 ? s * 1000 : null;
}

class ApiClient {
  #baseUrl;
  #token = null;
  #timeoutMs;
  #fetch;

  constructor({ baseUrl, timeoutMs = 10_000, fetchImpl = globalThis.fetch }) {
    this.#baseUrl = baseUrl.replace(/\/$/, '');
    this.#timeoutMs = timeoutMs;
    this.#fetch = fetchImpl;
  }

  get baseUrl() { return this.#baseUrl; }
  setToken(token) { this.#token = token; }
  clearToken() { this.#token = null; }
  get hasToken() { return this.#token !== null; }

  async #request(method, path, body) {
    const headers = { Accept: 'application/json' };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.#token) headers.Authorization = `Bearer ${this.#token}`;
    let res;
    try {
      res = await this.#fetch(this.#baseUrl + path, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (error) {
      const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      throw new ApiError('retryable', timedOut ? 'Request timed out' : 'Backend not reachable');
    }
    const text = await res.text().catch(() => '');
    let json = null;
    if (text) { try { json = JSON.parse(text); } catch { json = null; } }
    if (res.ok) return json;

    const code = json && typeof json.code === 'string' ? json.code : null;
    const info = { status: res.status, code, body: json, retryAfterMs: retryAfterMs(res.headers.get('retry-after')) };
    const message = (json && typeof json.error === 'string' && json.error) || `HTTP ${res.status}`;
    if (res.status === 429 || res.status >= 500) throw new ApiError('retryable', message, info);
    if (res.status === 401) throw new ApiError('auth', message, info);
    if (res.status === 403 && code === 'NO_ACTIVE_LAB') throw new ApiError('no_active_lab', message, info);
    throw new ApiError('fatal', message, info);
  }

  health() { return this.#request('GET', '/api/health'); }

  // Phase 9A: labId (optional) chooses the laboratory when several run at the same time.
  login({ loginId, password, client, labId = null }) {
    const body = { login_id: loginId, password, client };
    if (labId !== null) body.lab_id = labId;
    return this.#request('POST', '/api/agent/login', body);
  }

  getStatus() { return this.#request('GET', '/api/agent/status'); }

  postEvents(events) { return this.#request('POST', '/api/agent/events', { events }); }

  logout() { return this.#request('POST', '/api/agent/logout', { reason: 'student_exit' }); }

  toJSON() { return { baseUrl: this.#baseUrl, authenticated: this.hasToken }; }
}

module.exports = { ApiClient, ApiError };

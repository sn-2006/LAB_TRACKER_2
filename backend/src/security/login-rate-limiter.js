'use strict';
// Login rate limiting (SEC-08, OD-13 values approved as D6). In memory, single process.
//   per login ID: at most `perLoginId` FAILED attempts per window. Once reached, every further
//                 attempt for that login ID is refused until the window ends, even with the correct
//                 password (otherwise guessing could continue). A successful login clears the count.
//   per source IP: at most `perIp` attempts (successful or not) per window. The IP is the TCP peer
//                 address; X-Forwarded-For is ignored (spoofable; no proxy in the LAN deployment).
// Windows are fixed: they start with the first counted event for a key. The number of tracked keys
// is bounded (`maxEntries`); expired entries are pruned first, then the oldest.
// State is lost on restart (documented limitation).

class LoginRateLimiter {
  #perLoginId;
  #perIp;
  #windowMs;
  #now;
  #maxEntries;
  #failuresById = new Map();
  #attemptsByIp = new Map();

  constructor({ perLoginId, perIp, windowSeconds, now = Date.now, maxEntries = 10000 }) {
    for (const [name, v] of Object.entries({ perLoginId, perIp, windowSeconds, maxEntries })) {
      if (!Number.isInteger(v) || v < 1) throw new RangeError(`${name} must be a positive integer`);
    }
    this.#perLoginId = perLoginId;
    this.#perIp = perIp;
    this.#windowMs = windowSeconds * 1000;
    this.#now = now;
    this.#maxEntries = maxEntries;
  }

  static normaliseLoginId(loginId) {
    return String(loginId).trim().toLowerCase().slice(0, 128);
  }

  #current(map, key) {
    const bucket = map.get(key);
    if (!bucket) return null;
    if (bucket.resetAt <= this.#now()) { map.delete(key); return null; }
    return bucket;
  }

  #increment(map, key) {
    let bucket = this.#current(map, key);
    if (!bucket) {
      bucket = { count: 0, resetAt: this.#now() + this.#windowMs };
      map.set(key, bucket);
      this.#prune(map);
    }
    bucket.count++;
  }

  #prune(map) {
    if (map.size <= this.#maxEntries) return;
    const now = this.#now();
    for (const [k, b] of map) if (b.resetAt <= now) map.delete(k);
    for (const k of map.keys()) {
      if (map.size <= this.#maxEntries) break;
      map.delete(k); // oldest first (Map keeps insertion order)
    }
  }

  #retryAfter(bucket) {
    return Math.max(1, Math.ceil((bucket.resetAt - this.#now()) / 1000));
  }

  // { allowed: true } or { allowed: false, scope: 'ip' | 'login_id', retryAfterSeconds }
  check(ip, loginId) {
    const ipBucket = this.#current(this.#attemptsByIp, ip);
    if (ipBucket && ipBucket.count >= this.#perIp) return { allowed: false, scope: 'ip', retryAfterSeconds: this.#retryAfter(ipBucket) };
    const idBucket = this.#current(this.#failuresById, LoginRateLimiter.normaliseLoginId(loginId));
    if (idBucket && idBucket.count >= this.#perLoginId) {
      return { allowed: false, scope: 'login_id', retryAfterSeconds: this.#retryAfter(idBucket) };
    }
    return { allowed: true };
  }

  recordAttempt(ip) { this.#increment(this.#attemptsByIp, ip); }

  recordFailure(loginId) { this.#increment(this.#failuresById, LoginRateLimiter.normaliseLoginId(loginId)); }

  recordSuccess(loginId) { this.#failuresById.delete(LoginRateLimiter.normaliseLoginId(loginId)); }

  get size() { return { loginIds: this.#failuresById.size, ips: this.#attemptsByIp.size }; }
}

module.exports = { LoginRateLimiter };

// Tiny in-memory cache with expiry, used for outside API responses so the
// system stays within the free limits of PSGC and Nominatim.
export class TtlCache {
  #store = new Map();

  constructor({ ttlMs = 60_000, maxEntries = 500 } = {}) {
    this.ttlMs = ttlMs;
    this.maxEntries = maxEntries;
  }

  get(key) {
    const hit = this.#store.get(key);
    if (!hit) return undefined;
    if (hit.expires < Date.now()) {
      this.#store.delete(key);
      return undefined;
    }
    return hit.value;
  }

  set(key, value, ttlMs = this.ttlMs) {
    if (this.#store.size >= this.maxEntries) {
      // Drop the oldest entry (Maps keep insertion order).
      const oldestKey = this.#store.keys().next().value;
      this.#store.delete(oldestKey);
    }
    this.#store.set(key, { value, expires: Date.now() + ttlMs });
    return value;
  }

  has(key) {
    return this.get(key) !== undefined;
  }

  clear() {
    this.#store.clear();
  }

  get size() {
    return this.#store.size;
  }
}

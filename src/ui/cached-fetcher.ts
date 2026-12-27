/** A TTL-cached, in-flight-deduped wrapper around one fetch function. */
export interface CachedFetcher<T> {
  /** The cached value if still fresh, else null (for a sync, skeleton-free render). */
  peekFresh(): T | null;
  /** Resolve from a fresh cache or a deduped in-flight fetch; refreshes the cache. */
  get(): Promise<T>;
}

/** When a {@link createCachedFetcher} keeps a value, and for how long. */
export interface CachedFetcherOptions<T> {
  ttlMs: number;
  /** What gets stored (default: everything). */
  isCacheable?: (value: T) => boolean;
  /**
   * The version of the data behind the value. A value fetched, or being
   * fetched, under another version is not used.
   */
  version?: () => unknown;
}

/**
 * Wraps `fetchFn` with a single-slot TTL cache and in-flight dedup: the
 * shared engine behind the preview popover's sections, so their load paths
 * don't each re-implement the bookkeeping.
 *
 * The popover's fetch methods swallow network errors into an *empty* result
 * (`[]` / an empty distribution) rather than rejecting, so without
 * `isCacheable` an offline blip would pin a false-empty for the full TTL:
 * re-hover after the API recovers would still show nothing (R-05). Passing
 * `v => v.length > 0` (or the distribution equivalent) means an empty result
 * is never cached: the next open re-fetches and recovers. A genuinely-empty
 * user just re-fetches each open, which is cheap.
 */
export function createCachedFetcher<T>(
  fetchFn: () => Promise<T>,
  {ttlMs, isCacheable = () => true, version = () => 0}: CachedFetcherOptions<T>,
): CachedFetcher<T> {
  let cached: {value: T; at: number; version: unknown} | null = null;
  let inflight: {promise: Promise<T>; version: unknown} | null = null;
  const fresh = () =>
    cached &&
    Date.now() - cached.at < ttlMs &&
    Object.is(cached.version, version())
      ? cached
      : null;
  return {
    peekFresh: () => fresh()?.value ?? null,
    get() {
      const hit = fresh();
      if (hit) return Promise.resolve(hit.value);
      const now = version();
      let pending = inflight;
      if (!pending || !Object.is(pending.version, now)) {
        const started = {promise: fetchFn(), version: now};
        pending = started;
        inflight = started;
        const clear = () => {
          if (inflight === started) inflight = null;
        };
        void started.promise.then(clear, clear);
      }
      const {promise, version: asked} = pending;
      return promise.then(value => {
        if (isCacheable(value) && Object.is(asked, version())) {
          cached = {value, at: Date.now(), version: asked};
        }
        return value;
      });
    },
  };
}

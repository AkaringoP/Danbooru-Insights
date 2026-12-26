import {CountUnavailableError} from '../data-manager';
import {createLogger} from '../logger';
import {classifySyncFetchError} from '../fetch-retry';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * The saved statistics (piestats) and the counts behind them: reading one that is
 * fresh enough, saving one unless a count was lost, and counting a batch.
 */

const log = createLogger('Analytics');

/** Hears a pie's counts: how many are done, of how many. */
export type CountProgress = (done: number, total: number) => void;

/**
 * A tick per count done, reported to `onProgress` (0 of `total` at once,
 * so a wait shows 0% before the first count returns).
 */
export function countTicker(
  total: number,
  onProgress: CountProgress | undefined,
): () => void {
  let done = 0;
  onProgress?.(0, total);
  return () => onProgress?.(++done, total);
}

/** Count lookups for one stats run; remembers whether any were lost. */
export interface CountBatch {
  lookup(query: string): Promise<number>;
  /** True once a count failed transiently even after its retry. */
  readonly failed: boolean;
}

/**
 * Cache prelude shared by every distribution-stat fetcher. Skips the cache
 * read when forceRefresh is true or there is no uploaderId to key on.
 *
 * `maxAgeMs` (v9.6) lets count-driven distributions opt in to a TTL —
 * piestats records older than that age return null so the caller
 * refetches. Pass nothing to preserve the legacy "trust until reset"
 * behaviour for non-count caches (top posts, milestones, etc.).
 */
export async function tryGetCachedStats<T>(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number | null,
  forceRefresh: boolean,
  maxAgeMs?: number,
): Promise<T | null> {
  if (forceRefresh || !uploaderId) return null;
  const cached = await manager.getStats(cacheKey, uploaderId, maxAgeMs);
  return (cached as T | null) ?? null;
}

/**
 * Cache a freshly fetched stat only when every request behind it
 * succeeded. When some failed (typically a 429 during the post-sync
 * burst), the result holds zeros / nulls that mean "unknown", not "none";
 * saving it would serve the failure as fresh data for the whole cache
 * TTL — a rating pie with Explicit at 0, a Recent Popular widget saying
 * "No posts found". Instead the previous cached value is returned when
 * there is one (else the partial result), nothing is written, and the
 * next open retries.
 */
export async function cacheUnlessPartial<T>(
  manager: AnalyticsDataManager,
  cacheKey: string,
  uploaderId: number,
  result: T,
  failed: boolean,
): Promise<T> {
  if (!uploaderId) return result;
  if (!failed) {
    await manager.saveStats(cacheKey, uploaderId, result);
    return result;
  }
  log.warn('Partial fetch not cached', {cacheKey});
  const previous = (await manager.getStats(cacheKey, uploaderId)) as T | null;
  if (previous === null) manager.failedLoads.add(cacheKey);
  return previous ?? result;
}

/** Whether an empty `cacheKey` result means "could not load", not "none". */
export function loadFailed(
  manager: AnalyticsDataManager,
  cacheKey: string,
): boolean {
  return manager.failedLoads.has(cacheKey);
}

/** An empty result of a run that failed ({@link loadFailed}). */
export function failedLoad(
  manager: AnalyticsDataManager,
  cacheKey: string,
): never[] {
  manager.failedLoads.add(cacheKey);
  return [];
}

/**
 * Count fetcher for one stats run. A transient failure (429, 5xx,
 * timeout, network) is retried once: after a 429 the retry queues behind
 * the rate limiter's pause and slow start, so it lands after the burst
 * that caused it. A count still lost after that flips `failed`, and the
 * caller passes it to `cacheUnlessPartial` — a ranking built on a 0 that
 * means "unknown" (a top character dropped from the pie) must not be cached.
 *
 * Deterministic 4xx failures (e.g. 422 for a search over the viewer's tag
 * limit) are not retried and do not count as lost: refetching cannot
 * change them, and refusing to cache would re-run them on every open.
 *
 * A `null` count ({@link CountUnavailableError}) is lost but not retried:
 * the server caches that `null` for 5 minutes, so the retry would only
 * spend a count-lane point to read it back.
 */
export function countBatch(manager: AnalyticsDataManager): CountBatch {
  let failed = false;
  const fetchCount = async (query: string): Promise<number> => {
    try {
      return await manager.fetchRemoteCount(query);
    } catch (first: unknown) {
      if (first instanceof CountUnavailableError) {
        failed = true;
        throw first;
      }
      if (classifySyncFetchError(first) === 'fatal') throw first;
      try {
        return await manager.fetchRemoteCount(query);
      } catch (second: unknown) {
        if (
          second instanceof CountUnavailableError ||
          classifySyncFetchError(second) !== 'fatal'
        ) {
          failed = true;
        }
        throw second;
      }
    }
  };
  return {
    lookup: fetchCount,
    get failed() {
      return failed;
    },
  };
}

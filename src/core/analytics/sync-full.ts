/**
 * The Full Sync: numbered pages read by several workers and saved in order.
 */
import {SYNC_POST_FIELDS, toPostRecord} from '../post-record';
import {patchSyncMeta, responseServerTime} from '../sync-meta';
import {perfLogger} from '../perf-logger';
import {createLogger} from '../logger';
import {
  bulkPutSafe,
  evictOldestNonCurrentUser,
  requestPersistence,
} from '../quota-manager';
import {withSyncLock} from '../sync-lock';
import {syncState} from './sync-state';
import {
  classifySyncFetchError,
  SYNC_PAGE_MAX_ATTEMPTS,
  syncRetryDelayMs,
} from '../fetch-retry';
import type {TargetUser, DanbooruPost, SyncOutcome} from '../../types';
import {finishedSyncPatch} from './sync-repair';
import type {AnalyticsDataManager} from '../analytics-data-manager';

const log = createLogger('Analytics');

const workerLog = createLogger('Analytics:Worker');

/**
 * Parallel page fetches in the full sync. With about 1 s of server time per
 * 200-post page and 400 ms between a worker's pages, 5 workers send about
 * 3.5 requests per second on average: this count, not the limiter's cap,
 * sets a lone sync's pace. The cap (`CONFIG.RATE_LIMITER.rps`, 4.5) only
 * trims the moments when pages come back faster, and those bursts are what
 * Cloudflare's rule in front of Danbooru refuses (about 50 requests per
 * 10 s, T-213).
 *
 * It was briefly 4 (T-211, about 2.9 req/s), when the 429s were read as a
 * two-minute budget; that reading was ruled out and the cap took over the
 * job (measured 2026-11-13: 4 workers at a 4.5 cap, no 429 in three full
 * syncs of a 46k-upload account, 100–131 s each).
 */
export const SYNC_WORKERS = 5;

/**
 * Numbered pages the full sync asks for before it re-anchors the search on
 * `id:>` the last post it has. Danbooru answers 410 past the viewer's page
 * limit (`User.page_limit`: 1000 below Gold, 5000 from Gold), which at 200
 * posts a page used to end a Member's sync of a larger account at 200,000
 * posts. 1000 fits every level.
 */
export const SYNC_SEGMENT_PAGES = 1000;

/** Posts per full-sync page: Danbooru's largest `limit`. */
const SYNC_PAGE_LIMIT = 200;

/**
 * Pages the full sync's reorder buffer may hold before the workers stop
 * claiming new ones (T-504). Pages commit in order, so one page stuck in
 * its retries let the others pile up behind it without bound; this caps
 * that at 5,000 posts in memory, and the requests sent meanwhile.
 */
export const SYNC_BUFFER_MAX_PAGES = 25;

/** How often a worker held by a full buffer looks again (T-504). */
const SYNC_BUFFER_POLL_MS = 250;

/**
 * Resolves once the reorder buffer has room for another page — true — or
 * false when the run ends meanwhile (T-504).
 */
async function waitForBufferRoom(
  buffer: Map<number, unknown>,
  running: () => boolean,
): Promise<boolean> {
  while (buffer.size >= SYNC_BUFFER_MAX_PAGES) {
    if (!running()) return false;
    await new Promise(r => setTimeout(r, SYNC_BUFFER_POLL_MS));
  }
  return running();
}

/**
 * Syncs all posts for the user using parallel buffered fetching.
 * Orchestrator only — the three private helpers below
 * (calculateResumeStartId → createSyncPageWorker → finalizeSyncMetadata)
 * carry the actual logic.
 *
 * @param {Object} userInfo The user's info object.
 * @param {Function} onProgress Callback for progress updates (current, total).
 * @return {Promise<SyncOutcome>} `complete: false` when the run did not
 *   cover every page: the data is prefix-consistent but partial, so callers
 *   should warn rather than report success, and the next open resumes it.
 *   The two early returns below never fetched anything at all — they carry
 *   `started: false` so callers can tell "nothing changed" apart from
 *   "changed, but only partly".
 * @param options.pageLimit Posts per page, {@link SYNC_PAGE_LIMIT} unless
 *   a test serves smaller pages (a page shorter than this ends the run).
 */
export async function syncAllPosts(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  onProgress: (current: number, total: number, message?: string) => void,
  options: {pageLimit?: number},
): Promise<SyncOutcome> {
  if (!userInfo.id) {
    log.error('User ID required for sync');
    return {complete: false, started: false};
  }

  const uploaderId = parseInt(userInfo.id ?? '0');

  // One sync at a time in this tab, and one per user across the tabs.
  if (syncState.running) {
    log.warn('Sync already in progress');
    return {complete: false, started: false};
  }
  syncState.running = true;
  syncState.progress = {current: 0, total: 0, message: ''};
  syncState.onProgress = onProgress;
  try {
    const run = await withSyncLock('sync', uploaderId, () =>
      runFullSync(manager, userInfo, uploaderId, onProgress, options),
    );
    if (run.held) return run.value;
    log.warn('Another tab is syncing this user');
    return {complete: false, started: false, elsewhere: true};
  } finally {
    syncState.running = false;
    syncState.onProgress = null;
  }
}

/** {@link syncAllPosts} once it holds the user's lock. */
async function runFullSync(
  manager: AnalyticsDataManager,
  userInfo: TargetUser,
  uploaderId: number,
  onProgress: (current: number, total: number, message?: string) => void,
  options: {pageLimit?: number},
): Promise<SyncOutcome> {
  // Helper to broadcast progress
  const reportProgress = (c: number, t: number, msg: string = '') => {
    syncState.progress = {current: c, total: t, message: msg};
    if (syncState.onProgress) {
      syncState.onProgress(c, t, msg);
    }
    if (onProgress) onProgress(c, t, msg);
  };

  const perfStats = {
    totalPosts: 0,
    startId: 0,
    initialCurrentNo: 0,
    pagesCommitted: 0,
    finalCurrentNo: 0,
  };
  perfLogger.start('dbi:db:sync:full:total');
  const edge429sAtStart = manager.rateLimiter.trafficSummary().edge429s;
  const syncStartedAt = Date.now();

  try {
    // Mid-sync until it completes: the stale-data cleanup keeps the rows
    // of a run that fails (T-404).
    await patchSyncMeta(manager.db, uploaderId, {syncStartedAt});
    manager.forgetLocalRows(uploaderId);

    // 1. Get total count
    const total = await perfLogger.wrap('dbi:db:sync:full:countQuery', () =>
      manager.getTotalPostCount(userInfo),
    );
    perfStats.totalPosts = total;

    // 2. Resume Check — find startId + seed currentNo for sequential
    // `no` field assignment. See helper for the dropped early-return
    // guard ("startId === 0 && currentNo >= total" was unreachable —
    // currentNo only becomes positive when startId > 0).
    const resume = await manager.calculateResumeStartId(uploaderId);
    const {startId} = resume;
    let {currentNo} = resume;
    if (startId === 0 && !resume.fresh) {
      await patchSyncMeta(manager.db, uploaderId, {renumbering: true});
    }
    perfStats.startId = startId;
    perfStats.initialCurrentNo = currentNo;

    // A run from the start searches from the user's first post, not
    // `id:>0` (T-508). `startId` keeps meaning "from the start" for the
    // ghost prune and the completion stamps.
    const anchor = await manager.syncAnchor(userInfo, startId);

    // 3. Worker pool — claim pages, fetch with retry, commit in order.
    // Danbooru refuses numbered pages past the viewer's page limit, so the
    // pool runs one segment of SYNC_SEGMENT_PAGES at a time: when a
    // segment runs out of page numbers with posts still coming, the next
    // one searches `id:>` the last post committed and counts from page 1.
    let stuck = false;
    const seenIds = new Set<number>();
    // The segment's last page once one came back short or empty, and the
    // pages lost after their retries: a page claimed past the last one
    // holds nothing, so losing it is no gap.
    let lastPage = Infinity;
    let lostPages: number[] = [];
    const pageFailed = () => stuck || lostPages.some(p => p <= lastPage);
    let lastSeenId = anchor;
    let segmentStartId = anchor;
    // The server's clock at the first page: the rows reflect Danbooru as
    // of then at the latest (T-402's change watermark).
    let firstResponseAt: number | null = null;
    for (;;) {
      let pageOffset = 1;
      let hasMore = true;
      const buffer = new Map<number, DanbooruPost[]>();
      let nextExpectedPage = 1;
      lastPage = Infinity;
      lostPages = [];

      const worker = createSyncPageWorker(manager, {
        userInfo,
        uploaderId,
        startId: segmentStartId,
        limit: options.pageLimit ?? SYNC_PAGE_LIMIT,
        getCurrentNo: () => currentNo,
        bumpCurrentNo: () => ++currentNo,
        total,
        buffer,
        getNextExpectedPage: () => nextExpectedPage,
        bumpNextExpectedPage: () => ++nextExpectedPage,
        claimPage: () =>
          pageOffset <= SYNC_SEGMENT_PAGES ? pageOffset++ : null,
        getHasMore: () => hasMore,
        setHasMore: v => {
          hasMore = v;
        },
        markFailed: page => {
          lostPages.push(page);
        },
        markLast: page => {
          lastPage = Math.min(lastPage, page);
        },
        markSeen: ids => {
          for (const id of ids) {
            seenIds.add(id);
            if (id > lastSeenId) lastSeenId = id;
          }
        },
        noteResponse: resp => {
          if (firstResponseAt !== null) return;
          firstResponseAt = responseServerTime(resp, Date.now());
          if (resume.fresh)
            manager.notePendingSync(uploaderId, firstResponseAt);
        },
        reportProgress,
        perfStats,
      });

      const workers: Promise<void>[] = [];
      for (let i = 0; i < SYNC_WORKERS; i++) {
        workers.push(worker(i));
      }
      await Promise.all(workers);

      // Still more to fetch only if every page of the segment came back
      // with posts: no empty page (hasMore) and no failure.
      const segmentFull =
        hasMore && !pageFailed() && nextExpectedPage > SYNC_SEGMENT_PAGES;
      if (!segmentFull) break;
      if (lastSeenId <= segmentStartId) {
        // The next segment would repeat this one.
        log.error('Sync segment did not advance, stopping', {
          segmentStartId,
        });
        stuck = true;
        break;
      }
      segmentStartId = lastSeenId;
    }

    // Reconcile the re-fetched window before the completion stamps: drop
    // rows the remote no longer returns, so the local DB is a snapshot of
    // the window rather than a union of every sync that ever ran.
    const succeeded = !pageFailed();
    if (succeeded && perfStats.pagesCommitted > 0) {
      await manager.pruneGhostPosts(uploaderId, startId, seenIds);
    }

    await finalizeSyncMetadata(manager, {
      userInfo,
      uploaderId,
      startId,
      total,
      committed: currentNo,
      reportProgress,
      succeeded,
      firstResponseAt: firstResponseAt ?? syncStartedAt,
    });

    perfStats.finalCurrentNo = currentNo;
    return {complete: succeeded, started: true};
  } finally {
    perfLogger.end('dbi:db:sync:full:total', perfStats);
    // The edge's rule is unknown; a long sync is the best sample of it.
    // Logged even with no 429, which bounds the limit from below (T-209).
    const traffic = manager.rateLimiter.trafficSummary();
    log.info('Sync traffic', {
      edge429s: traffic.edge429s - edge429sAtStart,
      ...traffic.peakOk,
      pages: perfStats.pagesCommitted,
      elapsedMs: Date.now() - syncStartedAt,
    });
  }
}

/**
 * Build the worker function used by the syncAllPosts worker pool.
 * Each worker:
 *   1. claims the next page via `claimPage` (shared atomic counter),
 *   2. fetches with retries on 429 / 5xx / timeout / network errors
 *      (classifySyncFetchError, up to SYNC_PAGE_MAX_ATTEMPTS),
 *   3. buffers the result by page number,
 *   4. drains the buffer in order — bulkPut'ing each batch with
 *      `no: ++currentNo` sequential numbering.
 *
 * Ordered commit ensures the `no` field is monotonic across the whole
 * sync even though pages may complete out of order.
 *
 * Workers stagger their start (200ms * workerId) so the initial burst
 * doesn't all hit the API at once. Each worker's cycle is the server's
 * time for a page (about 1 s live) plus WORKER_DELAY (400ms), so
 * SYNC_WORKERS sets the sync's real pace; the shared rate limiter
 * (`CONFIG.RATE_LIMITER`) caps it when pages come back faster or other
 * traffic joins.
 */
function createSyncPageWorker(
  manager: AnalyticsDataManager,
  args: {
    userInfo: TargetUser;
    uploaderId: number;
    startId: number;
    /** Posts per page; a shorter page is the last. */
    limit: number;
    getCurrentNo: () => number;
    bumpCurrentNo: () => number;
    total: number;
    buffer: Map<number, DanbooruPost[]>;
    getNextExpectedPage: () => number;
    bumpNextExpectedPage: () => number;
    /** The next page number, or null once the segment has none left. */
    claimPage: () => number | null;
    getHasMore: () => boolean;
    setHasMore: (v: boolean) => void;
    /** A page lost after its retries. */
    markFailed: (page: number) => void;
    /** A page that came back short or empty: none after it holds posts. */
    markLast: (page: number) => void;
    markSeen: (ids: number[]) => void;
    /** Called with every successful page response (its `Date` header). */
    noteResponse: (resp: Response) => void;
    reportProgress: (c: number, t: number, msg?: string) => void;
    perfStats: {pagesCommitted: number};
  },
): (workerId: number) => Promise<void> {
  const {
    userInfo,
    uploaderId,
    startId,
    limit,
    getCurrentNo,
    bumpCurrentNo,
    total,
    buffer,
    getNextExpectedPage,
    bumpNextExpectedPage,
    claimPage,
    getHasMore,
    setHasMore,
    markFailed,
    markLast,
    markSeen,
    noteResponse,
    reportProgress,
    perfStats,
  } = args;
  const WORKER_DELAY = 400; // pause between pages, per worker

  // T-26 baseline: arrow complexity 20. Worker body — retry/backoff +
  // buffer commit ordering + sequential `no` assignment + completion
  // detection. Already a T-25 extracted helper; further split would
  // fragment the retry state.
  // eslint-disable-next-line complexity
  return async (workerId: number) => {
    const workerLabel = `dbi:db:sync:full:worker.${workerId}`;
    const pageLabel = `dbi:db:sync:full:page.w${workerId}`;
    const bulkPutLabel = `dbi:db:sync:full:bulkPut.w${workerId}`;
    let pagesFetched = 0;
    let pagesCommittedByWorker = 0;
    perfLogger.start(workerLabel);

    // Staggered Start: Prevent initial burst
    if (workerId > 0) await new Promise(r => setTimeout(r, workerId * 200));

    try {
      while (getHasMore()) {
        // 1. Claim a page — once the buffer has room (T-504): while an
        // earlier page is stuck in its retries, the pages behind it wait
        // in memory, and more requests would only add to them.
        if (!(await waitForBufferRoom(buffer, getHasMore))) return;
        const currentPage = claimPage();
        if (currentPage === null) return;
        perfLogger.start(pageLabel);
        let pageFetchedCount = 0;
        let pageAttempts = 0;

        try {
          const params: Record<string, string> = {
            limit: String(limit),
            page: String(currentPage),
            tags: `user:${userInfo.name.replace(/ /g, '_')} order:id id:>${startId}`,
            only: SYNC_POST_FIELDS,
          };
          const q = new URLSearchParams(params);
          const url = `/posts.json?${q.toString()}`;

          const pending = buffer.size;
          reportProgress(
            getCurrentNo(),
            total,
            `Fetching Page ${currentPage} (Pending: ${pending})...`,
          );

          // Retry Logic — see classifySyncFetchError for what is retried.
          let items: DanbooruPost[] | null = null;
          let attempts = 0;
          while (attempts < SYNC_PAGE_MAX_ATTEMPTS) {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 30000); // 30s Timeout
            try {
              const fetchResp = await manager.rateLimiter.fetch(url, {
                signal: controller.signal,
              });
              if (!fetchResp.ok) throw new Error(`HTTP ${fetchResp.status}`);
              noteResponse(fetchResp);
              items = await fetchResp.json();
              break; // Success
            } catch (err: unknown) {
              attempts++;
              const kind = classifySyncFetchError(err);
              workerLog.warn('Page fetch attempt failed', {
                workerId,
                page: currentPage,
                attempt: attempts,
                kind,
                error: err instanceof Error ? err.message : String(err),
              });

              if (kind === 'fatal' || attempts >= SYNC_PAGE_MAX_ATTEMPTS) {
                throw err; // Give up or fatal error
              }
              const waitMs = syncRetryDelayMs(
                kind,
                attempts,
                manager.rateLimiter.backoffRemainingMs(),
              );
              await new Promise(r => setTimeout(r, waitMs));
            } finally {
              clearTimeout(timeoutId);
            }
          }
          pageAttempts = attempts + 1;

          if (!items || items.length === 0) {
            markLast(currentPage);
            setHasMore(false); // Signal end
            return;
          }
          pageFetchedCount = items.length;
          pagesFetched++;

          // 2. Buffer the result
          buffer.set(currentPage, items);
          // A short page is the last (T-504): claim no more. Pages already
          // in flight past it come back empty.
          if (items.length < limit) {
            markLast(currentPage);
            setHasMore(false);
          }

          // 3. Ordered Commit Loop (Check if we can save)
          while (buffer.has(getNextExpectedPage())) {
            const expected = getNextExpectedPage();
            const batchItems = buffer.get(expected);
            buffer.delete(expected); // Remove from buffer

            if (batchItems && batchItems.length > 0) {
              // Assign Sequential Numbers
              const bulkData = batchItems.map((p: DanbooruPost) =>
                toPostRecord(p, bumpCurrentNo()),
              );

              perfLogger.start(bulkPutLabel);
              await bulkPutSafe(manager.db.posts, bulkData, () =>
                evictOldestNonCurrentUser(manager.db, uploaderId),
              );
              // Remember what the remote actually returned, so a clean run
              // can prune rows the remote no longer has (see pruneGhostPosts).
              markSeen(bulkData.map(r => r.id));
              perfLogger.end(bulkPutLabel, {
                workerId,
                page: expected,
                count: bulkData.length,
              });
              pagesCommittedByWorker++;
              perfStats.pagesCommitted++;

              // Update Progress — currentNo is monotonic via bumpCurrentNo
              const current = getCurrentNo();
              reportProgress(current, total > current ? total : current);
            }

            bumpNextExpectedPage();
          }
        } catch (e: unknown) {
          workerLog.error('Page failed, stopping sync', {
            workerId,
            page: currentPage,
            error: e,
          });
          // Stopping here leaves the DB prefix-consistent (ordered commit),
          // so the next sync resumes cleanly — but the run did NOT cover
          // every page. Flag it so the caller skips the "synced" stamp and
          // warns, instead of reporting success over partial data.
          markFailed(currentPage);
          setHasMore(false);
        } finally {
          perfLogger.end(pageLabel, {
            workerId,
            page: currentPage,
            fetched: pageFetchedCount,
            attempts: pageAttempts,
          });
        }

        // Rate Limit Sleep
        if (getHasMore()) {
          await new Promise(r => setTimeout(r, WORKER_DELAY));
        }
      }
    } finally {
      perfLogger.end(workerLabel, {
        workerId,
        pagesFetched,
        pagesCommittedByWorker,
      });
    }
  };
}

/**
 * Post-sync metadata: stamp last-sync date, mark post-metadata
 * backfill complete for full (fresh) syncs, evict stale data from
 * other users, refresh aggregated stats, and request persistent
 * storage (first-time engagement signal). Idempotent across calls
 * — safe to invoke per sync.
 */
async function finalizeSyncMetadata(
  manager: AnalyticsDataManager,
  args: {
    userInfo: TargetUser;
    uploaderId: number;
    startId: number;
    total: number;
    /** This user's post count after the run (resume seed + pages committed). */
    committed: number;
    reportProgress: (c: number, t: number, msg?: string) => void;
    succeeded: boolean;
    /** Server time of the run's first page response (ms). */
    firstResponseAt: number;
  },
): Promise<void> {
  const {
    userInfo,
    uploaderId,
    startId,
    total,
    committed,
    reportProgress,
    succeeded,
    firstResponseAt,
  } = args;

  // Completion claims are only written when every page landed. Stamping
  // them after a failed page would tell the next open "this user is fully
  // synced" over partial data, and the resume would never happen. The
  // stats refresh below still runs — what we did commit is
  // prefix-consistent and should be reflected in the UI.
  if (succeeded) {
    // Save "Last Synced Date" metadata
    const lastSyncKey = `danbooru_grass_last_sync_${userInfo.id}`;
    localStorage.setItem(lastSyncKey, new Date().toISOString());

    // A fresh (startId 0) run wrote every row with the current fields
    // version (`POST_FIELDS_VERSION`). An incremental one touched only the
    // last month: older rows may still lack the fields, and the backfill
    // brings them up (T-403).
    if (startId === 0) {
      await manager.recordFullSyncMeta(uploaderId, firstResponseAt);
    } else {
      await patchSyncMeta(manager.db, uploaderId, current => ({
        syncStartedAt: undefined,
        ...finishedSyncPatch(current),
      }));
      await manager.dropTimeZoneIfMixed(uploaderId);
    }
    await manager.noteProfileCount(userInfo, uploaderId);
  }

  // Other users' stale data (cleanupStaleData) is no longer cleaned here:
  // the app runs it once the dashboard after the sync is painted (T-503).

  // Signal UI: Processing Stats. A failed run reports what it actually
  // committed — painting total/total here showed "46,894 / 46,894 (100%)"
  // over a sync that had stopped thousands of posts short.
  reportProgress(
    succeeded ? total : Math.min(committed, total),
    total,
    'PREPARING',
  );

  // Refresh the critical (cheap, must-be-fresh) stats after sync. If startId
  // was 0, it was a Full Sync; otherwise it's a Partial Sync. Heavy tag
  // distributions freshen post-paint via the dashboard's SWR revalidate.
  // The rows changed: count them again (T-406).
  manager.forgetLocalRows(uploaderId);
  await manager.refreshCriticalStats(userInfo, startId === 0);

  // First successful sync = meaningful engagement signal. Ask the
  // browser for persistent storage so this user's analytics survive
  // Safari ITP / Chrome eviction heuristics. Idempotent across calls.
  // Not waited for: Firefox asks the user, and the sync would hang on
  // "Preparing report" until the prompt is answered.
  void requestPersistence();
}

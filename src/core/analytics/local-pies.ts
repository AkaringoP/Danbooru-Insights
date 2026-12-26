import type {LocalDistributions} from '../local-distributions';
import {
  LOCAL_PIES_FIELDS_VERSION,
  SOURCE_FIELDS_VERSION,
  TAG_FLAGS_FIELDS_VERSION,
} from '../post-record';
import {withUnknownSources} from '../source-sites';
import {readSyncMeta} from '../sync-meta';
import {createLogger} from '../logger';
import {getTopLevelFlags} from '../top-level-tags';
import type {TargetUser, DistributionItem} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * Pies counted from the synced rows instead of from Danbooru (T-406, T-703).
 */

const log = createLogger('Analytics');

/**
 * How long one scan's local distributions serve a dashboard load's pies
 * (T-406): the five callers run together, and a sync or backfill drops it.
 */
const LOCAL_DISTRIBUTIONS_MEMO_MS = 10_000;

/** Tags checked per top-level lookup on the local tag pies (T-406). */
const LOCAL_TOP_LEVEL_BATCH = 50;

/**
 * The most tags the local tag pies check for ten top-level ones: a few
 * lookups (cached 180 days), not one per tag of a dispersed account.
 */
const LOCAL_TOP_LEVEL_SCAN_LIMIT = 200;

/**
 * The user's distributions counted from the local rows, or null when the
 * rows may not stand for Danbooru's counts (T-406). All of:
 *  - `sync_meta.fieldsVersion` ≥ 2: every row holds the tag fields;
 *  - no sync under way or left failed (`syncStartedAt` unset), and a
 *    completed sync on record;
 *  - the rows' numbering is intact (T-404) and there is at least one.
 * Otherwise the pies keep counting with `/counts/posts.json`.
 *
 * The counts come from the open's one scan of the rows (T-501), shared
 * with the summary, the scatter and the monthly chart; the result serves
 * the status, rating, character and copyright pies and the user stats
 * for {@link LOCAL_DISTRIBUTIONS_MEMO_MS} and is dropped whenever the
 * user's rows change (sync, backfill, catch-up, reset).
 */
export async function getLocalDistributions(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<LocalDistributions | null> {
  if (!uploaderId) return null;
  const hit = manager.localDistributionsMemo.get(uploaderId);
  if (hit && Date.now() - hit.at < LOCAL_DISTRIBUTIONS_MEMO_MS) {
    return hit.value;
  }
  const value = countLocalDistributions(manager, uploaderId).catch(
    (e: unknown) => {
      log.warn('Local distributions failed, counting remotely', {error: e});
      return null;
    },
  );
  manager.localDistributionsMemo.set(uploaderId, {at: Date.now(), value});
  return value;
}

async function countLocalDistributions(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<LocalDistributions | null> {
  const meta = await readSyncMeta(manager.db, uploaderId);
  let notUsed: string | null = null;
  // Version 2 is enough here: a user the backfill is taking to a later
  // version keeps these pies local meanwhile.
  if ((meta?.fieldsVersion ?? 0) < LOCAL_PIES_FIELDS_VERSION) {
    notUsed = 'fields version below 2';
  } else if (meta?.syncStartedAt !== undefined) {
    notUsed = 'a sync is under way or failed';
  } else if (meta?.needsFullSync) {
    notUsed = 'changes past the catch-up limit';
  } else if (!localStorage.getItem(`danbooru_grass_last_sync_${uploaderId}`)) {
    notUsed = 'no completed sync';
  } else if (!(await manager.rowNumberingIntact(uploaderId))) {
    notUsed = 'row numbering has a gap';
  }
  if (notUsed) {
    log.debug('Pies count remotely', {uploaderId, reason: notUsed});
    return null;
  }
  // Counted in the open's one scan of the rows (T-501).
  const {local} = await manager.getRowSnapshot(uploaderId);
  return local.rows > 0 ? local : null;
}

/**
 * The local counts when they can serve the secondary pies too (T-703):
 * {@link getLocalDistributions}' conditions, and every row holding the
 * current tag flags — `sync_meta.fieldsVersion` at
 * {@link TAG_FLAGS_FIELDS_VERSION}, and no row without them. Otherwise
 * those pies count remotely (during the fields backfill, for one).
 */
export async function getLocalTagCounts(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<LocalDistributions | null> {
  const local = await manager.getLocalDistributions(uploaderId);
  if (!local) return null;
  const meta = await readSyncMeta(manager.db, uploaderId);
  if (
    (meta?.fieldsVersion ?? 0) < TAG_FLAGS_FIELDS_VERSION ||
    local.flaggedRows !== local.rows
  ) {
    log.debug('Secondary pies count remotely', {
      uploaderId,
      reason: 'tag flags not on every row (fields version below 3)',
    });
    return null;
  }
  return local;
}

/**
 * The local counts when they can serve the Source pie and the Artist pie
 * too: {@link getLocalDistributions}' conditions, and the rows written
 * with the source's host and the artist tags (`sync_meta.fieldsVersion` at
 * {@link SOURCE_FIELDS_VERSION}). Below it the Source pie waits for the
 * fields backfill and the Artist pie counts remotely.
 *
 * At that version a row can still lack them: the backfill rewrites only
 * the posts Danbooru returns, so a row whose post is gone from its search
 * (expunged, no longer this uploader's) keeps its old shape, and a copy
 * of the script from before v10 open in another tab writes rows without
 * them. Nothing would ever add them (the backfill runs once per version),
 * so such rows are counted as a source that is not a known site (Others)
 * and without an artist, rather than holding both pies back for good.
 */
export async function getLocalSourceCounts(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<LocalDistributions | null> {
  const local = await manager.getLocalDistributions(uploaderId);
  if (!local) return null;
  const meta = await readSyncMeta(manager.db, uploaderId);
  if ((meta?.fieldsVersion ?? 0) < SOURCE_FIELDS_VERSION) {
    log.debug('Source and artist pies not local', {
      uploaderId,
      reason: 'fields version below 4',
    });
    return null;
  }
  const unsourced = local.rows - local.sourcedRows;
  if (unsourced <= 0) return local;
  log.debug('Rows without a stored source counted as Others', {
    uploaderId,
    unsourced,
    rows: local.rows,
  });
  return {
    ...local,
    sourcedRows: local.rows,
    sourceHosts: withUnknownSources(local.sourceHosts, unsourced),
  };
}

/**
 * Sets every slice's count from the local tag counts (T-703) when the rows
 * can stand for them; true when it did, and the caller then sends none of
 * its counts. Shapes, cache keys and thumbnails stay as on the counted path.
 */
export async function fillFromLocalTags<T extends {count: number}>(
  manager: AnalyticsDataManager,
  uploaderId: number,
  slices: T[],
  countOf: (slice: T, local: LocalDistributions) => number,
): Promise<boolean> {
  const local = await manager.getLocalTagCounts(uploaderId);
  if (!local) return false;
  for (const slice of slices) slice.count = countOf(slice, local);
  return true;
}

/**
 * The character or copyright pie from local counts (T-406): the same
 * shape and cache key as the counted path, without `/related_tag.json`
 * or one count per candidate. Tags are ranked by their exact local count;
 * the top-level check (implication cache, {@link getTopLevelFlags}) walks
 * that order in batches until ten survive, and the sub-tag breakdown
 * reads the local counts too.
 */
export async function localTagDistribution(
  manager: AnalyticsDataManager,
  kind: 'character' | 'copyright',
  userInfo: TargetUser,
  local: LocalDistributions,
  reportSubStatus: ((msg: string) => void) | null,
  withThumbs: boolean,
): Promise<DistributionItem[]> {
  const uploaderId = parseInt(userInfo.id || '0');
  const cacheKey = kind === 'character' ? 'character_dist' : 'copyright_dist';
  const counts = kind === 'character' ? local.characters : local.copyrights;
  const ranked = [...counts].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  const top10: DistributionItem[] = [];
  for (
    let i = 0;
    i < ranked.length && i < LOCAL_TOP_LEVEL_SCAN_LIMIT && top10.length < 10;
    i += LOCAL_TOP_LEVEL_BATCH
  ) {
    const batch = ranked.slice(i, i + LOCAL_TOP_LEVEL_BATCH);
    const flags = await getTopLevelFlags(
      manager.rateLimiter,
      manager.db,
      batch.map(([tag]) => tag),
    );
    for (const [tag, count] of batch) {
      if (top10.length >= 10) break;
      if (flags.get(tag) === false) continue;
      top10.push({
        name: tag.replace(/_/g, ' '),
        tagName: tag,
        count,
        frequency: count / local.rows,
        thumb: null,
        isOther: false,
      });
    }
  }

  await manager.attachSubTagBreakdownsFrom(
    top10,
    new Set(counts.keys()),
    async sub => counts.get(sub) ?? 0,
  );

  // Others = the user's posts − Σ top 10; see getCharacterDistribution.
  const sum = top10.reduce((acc, item) => acc + item.count, 0);
  const others = Math.max(0, local.rows - sum);
  if (others > 0) {
    top10.push({
      name: 'Others',
      tagName: '',
      count: others,
      frequency: 0,
      thumb: '',
      isOther: true,
    });
  }

  await manager.carryOverThumbs(
    cacheKey,
    uploaderId,
    top10,
    kind === 'character',
  );
  const shown = await manager.cacheUnlessPartial(
    cacheKey,
    uploaderId,
    top10,
    false,
  );
  await manager.attachThumbs(
    cacheKey,
    uploaderId,
    shown,
    userInfo,
    reportSubStatus,
    true,
    withThumbs,
  );
  return shown;
}

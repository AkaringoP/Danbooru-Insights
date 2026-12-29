/**
 * The one scan of a user's synced rows that a dashboard open makes, and what is
 * remembered of it.
 */
import {
  createLocalDistributionCounter,
  type LocalDistributions,
} from '../local-distributions';
import {UNKNOWN_SOURCE} from '../source-sites';
import {createBestPostPicker, type BestPosts} from '../best-posts';
import {createBackgroundPicker, type CardCandidate} from '../profile-card';
import {createYearTagCounter, type YearTagCounts} from '../taste-timeline';
import {createSignatureScan, type SignatureRows} from '../signature-tags';
import type {ScatterDataPoint, PostRecord} from '../../types';
import type {AnalyticsDataManager} from '../analytics-data-manager';

/**
 * How long one scan of a user's rows serves the dashboard. An open
 * reads it for the summary, the scatter, the monthly chart and the local
 * pies within seconds; the limit bounds how long a write from elsewhere
 * (another tab's sync) could go unseen, and how long the memory is held.
 */
const ROW_SNAPSHOT_MEMO_MS = 60_000;

/** What the dashboard needs from one pass over a user's rows. */
export interface RowSnapshot {
  /** One scatter point per row with a `created_at`, in the index's order. */
  points: ScatterDataPoint[];
  /**
   * Each point's `created_at` date part as stored (`YYYY-MM-DD`, in the
   * viewer's time zone at the sync), the summary's and monthly chart's key.
   */
  days: string[];
  /** Every row counted for the local pies; used only when they qualify. */
  local: LocalDistributions;
  /** The taste timeline's counts; used only when the local pies qualify. */
  years: YearTagCounts;
  /** The profile card's picture candidates; used only when they qualify. */
  candidates: CardCandidate[];
  /** The pies' pictures; used only when the rows can count the pie. */
  best: BestPosts;
  /** Each row's tags for Signature Characters; used only when the pies qualify. */
  signature: SignatureRows;
  /**
   * Posts per stored source host among those of the last 365 days (at the
   * scan), At a glance's "lately"; used only when the sources qualify.
   */
  recentSourceHosts: Map<string, number>;
}

/** Rows per read of a scan ({@link AnalyticsDataManager} `eachRowBatch`). */
const ROW_BATCH = 1000;

/** Gathers a {@link RowSnapshot} from a user's rows, given one at a time. */
function createRowScan(): {
  add: (row: PostRecord) => void;
  size: () => number;
  result: () => RowSnapshot;
} {
  let size = 0;
  const points: ScatterDataPoint[] = [];
  const days: string[] = [];
  const counter = createLocalDistributionCounter();
  const years = createYearTagCounter();
  const picker = createBackgroundPicker();
  const best = createBestPostPicker();
  const signature = createSignatureScan();
  const recentSourceHosts = new Map<string, number>();
  const yearAgo = Date.now() - 365 * 86_400_000;
  const add = (row: PostRecord): void => {
    size++;
    counter.add(row);
    years.add(row);
    picker.add(row);
    best.add(row);
    signature.add(row);
    if (!row.created_at) return;
    // Timestamps plot faster than date strings.
    const at = new Date(row.created_at).getTime();
    points.push({
      id: row.id,
      d: at,
      s: row.score || 0,
      t: row.tag_count_general || 0,
      tc: typeof row.tc === 'number' ? row.tc : undefined,
      r: row.rating,
      dn: row.down_score,
      del: row.is_deleted,
      ban: row.is_banned,
    });
    days.push(row.created_at.split('T')[0]);
    if (at >= yearAgo) {
      // A row without a stored source is a source not known, as the
      // lifetime tally counts it (`withUnknownSources`).
      const host = typeof row.src === 'string' ? row.src : UNKNOWN_SOURCE;
      recentSourceHosts.set(host, (recentSourceHosts.get(host) ?? 0) + 1);
    }
  };
  return {
    add,
    size: () => size,
    result: () => ({
      points,
      days,
      local: counter.result(),
      years: years.result(),
      candidates: picker.result(),
      best: best.result(),
      signature: signature.result(),
      recentSourceHosts,
    }),
  };
}

/** What was read from the users' rows lately, by user. */
export interface RowMemos {
  snapshots: Map<number, {at: number; value: Promise<RowSnapshot>}>;
  distributions: Map<
    number,
    {at: number; value: Promise<LocalDistributions | null>}
  >;
  /** How often each user's rows have changed on this page. */
  versions: Map<number, number>;
}

const rowMemos = new WeakMap<object, RowMemos>();

/**
 * The page's one set of {@link RowMemos} for a database, shared by its
 * managers (the app's and one per dashboard open): a dashboard closed and
 * opened again reads the rows it already has, and whoever changes the rows
 * drops them for all.
 */
export function rowMemosOf(db: object | null | undefined): RowMemos {
  const known = db && rowMemos.get(db);
  if (known) return known;
  const memos: RowMemos = {
    snapshots: new Map(),
    distributions: new Map(),
    versions: new Map(),
  };
  if (db) rowMemos.set(db, memos);
  return memos;
}

/**
 * Drops what was read from the user's rows (the scan and the local pies)
 * after they changed: a sync, a backfill, a catch-up that changed rows,
 * a reset.
 */
export function forgetLocalRows(
  manager: AnalyticsDataManager,
  uploaderId: number,
): void {
  manager.localDistributionsMemo.delete(uploaderId);
  manager.rowSnapshotMemo.delete(uploaderId);
  manager.forgetRowCount(uploaderId);
  const {versions} = rowMemosOf(manager.db);
  versions.set(uploaderId, (versions.get(uploaderId) ?? 0) + 1);
}

/**
 * A number that changes whenever the user's rows do ({@link forgetLocalRows}),
 * for what is kept of them outside the managers.
 */
export function rowsVersion(
  manager: AnalyticsDataManager,
  uploaderId: number,
): number {
  return rowMemosOf(manager.db).versions.get(uploaderId) ?? 0;
}

/**
 * The user's rows read once for the dashboard: the summary, the
 * monthly chart, the scatter and the local pies all derive from it, so an
 * open reads `posts` once instead of four times. Kept for
 * {@link ROW_SNAPSHOT_MEMO_MS} and dropped when the rows change
 * ({@link forgetLocalRows}); a failed read is not kept.
 */
export function getRowSnapshot(
  manager: AnalyticsDataManager,
  uploaderId: number,
): Promise<RowSnapshot> {
  const hit = manager.rowSnapshotMemo.get(uploaderId);
  if (hit && Date.now() - hit.at < ROW_SNAPSHOT_MEMO_MS) return hit.value;
  const entry = {at: Date.now(), value: scanRows(manager, uploaderId)};
  manager.rowSnapshotMemo.set(uploaderId, entry);
  const drop = () => {
    if (manager.rowSnapshotMemo.get(uploaderId) === entry) {
      manager.rowSnapshotMemo.delete(uploaderId);
    }
  };
  void entry.value.catch(drop);
  // Let the memory go once expired: the app's own manager lives as long
  // as the page. (A timer that runs early, as test stubs do, keeps it.)
  setTimeout(() => {
    if (Date.now() - entry.at >= ROW_SNAPSHOT_MEMO_MS) drop();
  }, ROW_SNAPSHOT_MEMO_MS);
  return entry.value;
}

/**
 * One pass over the user's rows: {@link RowSnapshot}.
 * @param added Uploads that are not stored, counted with them.
 */
export async function scanRows(
  manager: AnalyticsDataManager,
  uploaderId: number,
  added: readonly PostRecord[] = [],
): Promise<RowSnapshot> {
  const total = await manager.rowCount(uploaderId);
  const batched = createRowScan();
  await eachRowBatch(manager, uploaderId, rows => rows.forEach(batched.add));
  if (batched.size() === total) {
    for (const row of added) batched.add(row);
    return batched.result();
  }
  // Rows the numbers do not reach (without one, or two of the same at the
  // edge of a batch): one by one, whatever the rows hold.
  const scan = createRowScan();
  await manager.db.posts
    .where('uploader_id')
    .equals(uploaderId)
    .each((row: PostRecord) => scan.add(row));
  for (const row of added) scan.add(row);
  return scan.result();
}

/**
 * The user's rows by their number, {@link ROW_BATCH} at a time. A cursor
 * hands over one row per event, which cost more than the reading (48,000
 * rows: 924 ms against 577; a phone about twice as much), and one read
 * of everything holds the page still. Between two batches it can draw.
 */
async function eachRowBatch(
  manager: AnalyticsDataManager,
  uploaderId: number,
  take: (rows: PostRecord[]) => void,
): Promise<void> {
  let last = -Infinity;
  for (;;) {
    const rows: PostRecord[] = await manager.db.posts
      .where('[uploader_id+no]')
      .between([uploaderId, last], [uploaderId, Infinity], false, true)
      .limit(ROW_BATCH)
      .toArray();
    take(rows);
    if (rows.length < ROW_BATCH) return;
    last = rows[rows.length - 1].no;
  }
}

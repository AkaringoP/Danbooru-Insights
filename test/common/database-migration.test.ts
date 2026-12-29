/**
 * Opening `DanbooruGrassDB` from every state a user's browser can hold, on a
 * real IndexedDB (fake-indexeddb) rather than the mocks the other DB tests
 * use.
 *
 * The incident behind this file (v9.12.2, reported 2026-12-09): an old copy
 * of the script (v5.x–v8, which loaded Dexie unpinned from unpkg and so now
 * runs Dexie 4) opened the database after v9 had upgraded it to schema v13.
 * Dexie 4 opens a database at whatever version it holds, sees that the
 * `posts` indexes the old schema declares are missing (v13 dropped them) and
 * puts them back by raising the native version by one, 130 → 131. Dexie 3
 * then refused to open a database "higher than the version requested", and
 * only deleting the database got the user out.
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {Database, oldCopyTraces} from '../../src/core/database';

const DB_NAME = 'DanbooruGrassDB';

/** Every store of schema v13, the one the current build declares. */
const CURRENT_STORES = [
  'approvals',
  'approvals_detail',
  'completed_years',
  'grass_settings',
  'hourly_stats',
  'notes',
  'piestats',
  'posts',
  'sync_meta',
  'tag_analytics',
  'tag_implications_cache',
  'tag_monthly_counts',
  'uploads',
  'user_stats',
];

const GRASS = {
  uploads: 'id, userId, date, count',
  approvals: 'id, userId, date, count',
  notes: 'id, userId, date, count',
};
const OLD_POSTS =
  'id, uploader_id, no, created_at, score, rating, tag_count_general';

/**
 * The whole schema each released version declared, as the old scripts wrote
 * it. v5 is the v5.4 script's own declaration (commit 447da8a), which is
 * also the schema an old copy holds when it comes back.
 */
const LEGACY_SCHEMAS: Record<number, Record<string, string>> = {
  5: {
    ...GRASS,
    posts: OLD_POSTS,
    piestats: '[key+userId], userId, updated_at',
    completed_years: 'id, userId, metric, year',
    approvals_detail: 'id, userId',
    hourly_stats: 'id, userId, metric, year',
    bubble_data: '[userId+copyright], userId, copyright, updated_at',
  },
  7: {
    ...GRASS,
    posts: OLD_POSTS,
    piestats: '[key+userId], userId, updated_at',
    completed_years: 'id, userId, metric, year',
    approvals_detail: 'id, userId',
    hourly_stats: 'id, userId, metric, year',
    bubble_data: '[userId+copyright], userId, copyright, updated_at',
    tag_analytics: 'tagName, updatedAt',
    grass_settings: 'userId',
  },
  10: {
    ...GRASS,
    posts: `${OLD_POSTS}, [uploader_id+no], [uploader_id+score]`,
    piestats: '[key+userId], userId, updated_at',
    completed_years: 'id, userId, metric, year',
    approvals_detail: 'id, userId',
    hourly_stats: 'id, userId, metric, year',
    tag_analytics: 'tagName, updatedAt',
    grass_settings: 'userId',
    user_stats: 'userId',
  },
  12: {
    ...GRASS,
    posts: `${OLD_POSTS}, [uploader_id+no], [uploader_id+score], [uploader_id+created_at]`,
    piestats: '[key+userId], userId, updated_at',
    completed_years: 'id, userId, metric, year',
    approvals_detail: 'id, userId',
    hourly_stats: 'id, userId, metric, year',
    tag_analytics: 'tagName, updatedAt',
    grass_settings: 'userId',
    user_stats: 'userId',
    tag_monthly_counts: '[tag+yearMonth], tag, fetchedAt',
    tag_implications_cache: 'tagName, fetchedAt',
  },
};

const SAMPLE_POSTS = [
  {id: 101, uploader_id: 7, no: 1, created_at: '2026-01-01T00:00:00+09:00'},
  {id: 102, uploader_id: 7, no: 2, created_at: '2026-01-02T00:00:00+09:00'},
  {id: 201, uploader_id: 8, no: 1, created_at: '2026-01-03T00:00:00+09:00'},
];
const SAMPLE_UPLOAD = {id: '7_2026-01-01', userId: '7', date: '2026-01-01'};

/** Creates the database as a released version left it, with a few rows. */
async function createLegacyDb(version: number): Promise<void> {
  const db = new Dexie(DB_NAME);
  db.version(version).stores(LEGACY_SCHEMAS[version]);
  await db.open();
  await db.table('posts').bulkPut(SAMPLE_POSTS);
  await db.table('uploads').put({...SAMPLE_UPLOAD, count: 3});
  db.close();
}

/** Opens the database without asking for a version, as Dexie 4 does. */
function rawOpen(
  version?: number,
  onUpgrade?: (db: IDBDatabase, tx: IDBTransaction) => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req =
      version === undefined
        ? indexedDB.open(DB_NAME)
        : indexedDB.open(DB_NAME, version);
    req.onupgradeneeded = () => onUpgrade?.(req.result, req.transaction!);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/** The parts of a Dexie schema string the legacy schemas use. */
function parseSpec(spec: string): {
  primKey: string | string[];
  indexes: Array<{name: string; keyPath: string | string[]}>;
} {
  const parts = spec.split(',').map(s => s.trim());
  const keyPathOf = (p: string) =>
    p.startsWith('[') ? p.slice(1, -1).split('+') : p;
  return {
    primKey: keyPathOf(parts[0]),
    indexes: parts.slice(1).map(p => ({name: p, keyPath: keyPathOf(p)})),
  };
}

/**
 * What an old copy running Dexie 4 does to the database it opens: open at
 * the stored version, and when a store or index it declares is missing,
 * reopen one version higher and add only what is missing (Dexie 4's
 * `verifyInstalledSchema` / `patchCurrentVersion`; nothing is removed).
 * Checked against the real Dexie 4.4.7 with the v5.4 script's schema in
 * Chromium: 130 → 131, the five dropped `posts` indexes and `bubble_data`
 * added back, and no further raise on the next open.
 * @return The native version the database is left at.
 */
async function openAsOldCopy(schema: Record<string, string>): Promise<number> {
  const probe = await rawOpen();
  const stored = probe.version;
  const tx = probe.transaction(Array.from(probe.objectStoreNames), 'readonly');
  const missing = Object.entries(schema).some(([name, spec]) => {
    if (!probe.objectStoreNames.contains(name)) return true;
    const store = tx.objectStore(name);
    return parseSpec(spec).indexes.some(
      i => !store.indexNames.contains(i.name),
    );
  });
  probe.close();
  if (!missing) return stored;

  const patched = await rawOpen(stored + 1, (db, upgradeTx) => {
    for (const [name, spec] of Object.entries(schema)) {
      const {primKey, indexes} = parseSpec(spec);
      const store = db.objectStoreNames.contains(name)
        ? upgradeTx.objectStore(name)
        : db.createObjectStore(name, {keyPath: primKey});
      for (const i of indexes) {
        if (!store.indexNames.contains(i.name)) {
          store.createIndex(i.name, i.keyPath);
        }
      }
    }
  });
  const version = patched.version;
  patched.close();
  return version;
}

/** Opens the current build's database, checks it reads, closes it. */
async function openCurrent(): Promise<{
  version: number;
  stores: string[];
  posts: number;
  byNo: number | undefined;
  uploads: number;
}> {
  const db = new Database();
  try {
    await db.open();
    return {
      version: db.backendDB().version,
      stores: Array.from(db.backendDB().objectStoreNames).sort(),
      posts: await db.posts.count(),
      byNo: (await db.posts.where('[uploader_id+no]').equals([7, 2]).first())
        ?.id,
      uploads: await db.uploads.count(),
    };
  } finally {
    db.close();
  }
}

describe('opening DanbooruGrassDB on a real IndexedDB', () => {
  beforeEach(() => {
    // The versionchange handler reloads the page; there is none here.
    vi.stubGlobal('window', {location: {reload: vi.fn()}});
    // Dexie 4 warns when it patches a schema; keep the output clean.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await Dexie.delete(DB_NAME);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('creates schema v13 from nothing', async () => {
    const opened = await openCurrent();
    expect(opened.version).toBe(130);
    expect(opened.stores).toEqual(CURRENT_STORES);
    expect(opened.posts).toBe(0);
  });

  it.each([5, 7, 10, 12])(
    'upgrades a v%i database and keeps its rows',
    async version => {
      await createLegacyDb(version);
      const opened = await openCurrent();
      expect(opened.version).toBe(130);
      expect(opened.stores).toEqual(CURRENT_STORES);
      expect(opened.posts).toBe(SAMPLE_POSTS.length);
      expect(opened.byNo).toBe(102);
      expect(opened.uploads).toBe(1);
    },
  );

  it('opens after an old copy raised the version past v13 (the incident)', async () => {
    await createLegacyDb(5);
    expect((await openCurrent()).version).toBe(130);
    expect(await openAsOldCopy(LEGACY_SCHEMAS[5])).toBe(131);

    const opened = await openCurrent();
    expect(opened.version).toBe(131);
    expect(opened.posts).toBe(SAMPLE_POSTS.length);
    expect(opened.byNo).toBe(102);
    expect(opened.uploads).toBe(1);
  });

  it('patches the database the way a real Dexie 4 old copy does', async () => {
    const shape = async () => {
      const db = await rawOpen();
      const stores = Array.from(db.objectStoreNames).sort();
      const tx = db.transaction(stores, 'readonly');
      const indexes = Object.fromEntries(
        stores.map(s => [s, Array.from(tx.objectStore(s).indexNames).sort()]),
      );
      const version = db.version;
      db.close();
      return {version, stores, indexes};
    };

    await createLegacyDb(5);
    await openCurrent();
    await openAsOldCopy(LEGACY_SCHEMAS[5]);
    const byHelper = await shape();
    await Dexie.delete(DB_NAME);

    await createLegacyDb(5);
    await openCurrent();
    const oldCopy = new Dexie(DB_NAME);
    oldCopy.version(5).stores(LEGACY_SCHEMAS[5]);
    await oldCopy.open();
    oldCopy.close();
    const byDexie = await shape();

    expect(byDexie.version).toBe(131);
    expect(byDexie).toEqual(byHelper);
  });

  it('settles at one version when an old copy stays installed', async () => {
    await createLegacyDb(5);
    await openCurrent();
    await openAsOldCopy(LEGACY_SCHEMAS[5]);
    for (let i = 0; i < 2; i++) {
      expect((await openCurrent()).version).toBe(131);
      expect(await openAsOldCopy(LEGACY_SCHEMAS[5])).toBe(131);
    }
  });

  it('reloads an open tab once when an old copy raises the version, then stays', async () => {
    await createLegacyDb(5);
    const reload = window.location.reload as ReturnType<typeof vi.fn>;

    // A v9 tab is open when the old copy patches the schema: the tab must
    // let go (versionchange → close + reload), or the old copy's upgrade
    // would wait on it.
    const tab = new Database();
    await tab.open();
    expect(await openAsOldCopy(LEGACY_SCHEMAS[5])).toBe(131);
    expect(reload).toHaveBeenCalledOnce();
    expect(tab.isOpen()).toBe(false);

    // The reloaded tab opens at 131; the old copy finds nothing to add, so
    // nothing asks the tab to close again.
    const reloaded = new Database();
    await reloaded.open();
    expect(await openAsOldCopy(LEGACY_SCHEMAS[5])).toBe(131);
    expect(reloaded.isOpen()).toBe(true);
    expect(await reloaded.posts.count()).toBe(SAMPLE_POSTS.length);
    reloaded.close();
    expect(reload).toHaveBeenCalledOnce();
  });

  it('warns once, on open, when an old copy has been there', async () => {
    const warnings = () =>
      (console.warn as unknown as ReturnType<typeof vi.fn>).mock.calls
        .map(args => String(args[0]))
        .filter(m => m.includes('older copy'));

    await createLegacyDb(5);
    await openCurrent();
    expect(warnings()).toEqual([]);

    await openAsOldCopy(LEGACY_SCHEMAS[5]);
    await openCurrent();
    expect(warnings()).toHaveLength(1);
  });

  it('names each trace an old copy leaves', () => {
    expect(oldCopyTraces(130, CURRENT_STORES)).toEqual([]);
    expect(oldCopyTraces(131, [...CURRENT_STORES, 'bubble_data'])).toEqual([
      'native version 131 is not a multiple of 10 (a Dexie 4 schema patch)',
      'bubble_data store present (declared only by v5–v7)',
    ]);
  });

  it('opens a database a newer build left at a higher schema', async () => {
    // A later release (schema v14 with one more table), then a roll back to
    // this build.
    const newer = new Dexie(DB_NAME);
    newer.version(14).stores({
      ...LEGACY_SCHEMAS[12],
      posts: 'id, uploader_id, [uploader_id+no], [uploader_id+created_at]',
      sync_meta: 'userId',
      future_table: 'id',
    });
    await newer.open();
    await newer.table('posts').bulkPut(SAMPLE_POSTS);
    newer.close();

    const opened = await openCurrent();
    expect(opened.version).toBe(140);
    expect(opened.posts).toBe(SAMPLE_POSTS.length);
    expect(opened.byNo).toBe(102);
  });
});

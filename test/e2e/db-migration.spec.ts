import {expect, test, type Page} from '@playwright/test';

/**
 * The database incident of v9.12.2 in a real browser IndexedDB (T-805):
 * an old copy of the script (v5.x–v8, Dexie 4 through an unpinned
 * @require) reopens the database v9 upgraded to schema v13, puts back the
 * `posts` indexes v13 dropped and raises the native version 130 → 131.
 * Dexie 3.2.7 then refused to open it (VersionError); the Dexie 4 build
 * opens it. The vitest suite covers the same on fake-indexeddb
 * (test/common/database-migration.test.ts); this is the browser's own IndexedDB.
 * No screenshot baseline.
 */

/** The v5.4 script's declaration (commit 447da8a). */
const V5_SCHEMA = {
  uploads: 'id, userId, date, count',
  approvals: 'id, userId, date, count',
  notes: 'id, userId, date, count',
  posts: 'id, uploader_id, no, created_at, score, rating, tag_count_general',
  piestats: '[key+userId], userId, updated_at',
  completed_years: 'id, userId, metric, year',
  approvals_detail: 'id, userId',
  hourly_stats: 'id, userId, metric, year',
  bubble_data: '[userId+copyright], userId, copyright, updated_at',
};

type Step = {
  version?: number;
  posts?: number;
  byNo?: number;
  error?: string;
};

/** The part of Dexie the steps use, as seen from the page. */
interface PageTable {
  bulkPut(rows: object[]): Promise<unknown>;
  count(): Promise<number>;
  where(index: string): {
    equals(key: unknown[]): {first(): Promise<{id: number} | undefined>};
  };
}
interface PageDb {
  version(n: number): {stores(schema: Record<string, string>): unknown};
  open(): Promise<unknown>;
  close(): void;
  backendDB(): IDBDatabase;
  table(name: string): PageTable;
  posts: PageTable;
}
type HarnessWindow = Window & {
  __di: {
    Dexie: (new (name: string) => PageDb) & {
      delete(name: string): Promise<void>;
    };
    Database: new () => PageDb;
  };
};

async function openPage(page: Page): Promise<void> {
  await page.goto('/test/e2e/harness/db-migration.html');
  await page.waitForSelector('body[data-ready="1"]', {state: 'attached'});
}

/** One page load of the old copy: opens with its own schema, maybe seeds. */
function oldCopy(page: Page, seed: boolean): Promise<Step> {
  return page.evaluate(
    async ({schema, seed}) => {
      const {Dexie} = (window as unknown as HarnessWindow).__di;
      const db = new Dexie('DanbooruGrassDB');
      db.version(5).stores(schema);
      try {
        await db.open();
        if (seed) {
          await db.table('posts').bulkPut([
            {id: 101, uploader_id: 7, no: 1, created_at: '2026-01-01'},
            {id: 102, uploader_id: 7, no: 2, created_at: '2026-01-02'},
          ]);
        }
        return {version: db.backendDB().version};
      } catch (e) {
        return {error: `${(e as Error).name}: ${(e as Error).message}`};
      } finally {
        db.close();
      }
    },
    {schema: V5_SCHEMA, seed},
  );
}

/** One page load of this build: opens its database and reads it. */
function currentBuild(page: Page): Promise<Step> {
  return page.evaluate(async () => {
    const db = new (window as unknown as HarnessWindow).__di.Database();
    try {
      await db.open();
      const hit = await db.posts
        .where('[uploader_id+no]')
        .equals([7, 2])
        .first();
      return {
        version: db.backendDB().version,
        posts: await db.posts.count(),
        byNo: hit?.id,
      };
    } catch (e) {
      return {error: `${(e as Error).name}: ${(e as Error).message}`};
    } finally {
      db.close();
    }
  });
}

test('opens the database after an old copy raised its version', async ({
  page,
}) => {
  await openPage(page);
  await page.evaluate(() =>
    (window as unknown as HarnessWindow).__di.Dexie.delete('DanbooruGrassDB'),
  );

  expect(await oldCopy(page, true)).toEqual({version: 50});
  expect(await currentBuild(page)).toEqual({version: 130, posts: 2, byNo: 102});
  expect(await oldCopy(page, false)).toEqual({version: 131});
  expect(await currentBuild(page)).toEqual({version: 131, posts: 2, byNo: 102});

  // An old copy left installed: the version stays where it is.
  expect(await oldCopy(page, false)).toEqual({version: 131});
  expect(await currentBuild(page)).toEqual({version: 131, posts: 2, byNo: 102});
});

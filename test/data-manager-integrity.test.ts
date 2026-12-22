/**
 * DataManager data integrity tests.
 *
 * Covers: remote/local count comparison, safe deletion boundaries,
 * year completion cache, 3-day safety buffer, user ID validation,
 * hourly stats delta merge, and clearCache.
 */
import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {CountUnavailableError, DataManager} from '../src/core/data-manager';
import type {Metric, TargetUser} from '../src/types';

// ---------------------------------------------------------------------------
// Helpers: Dexie mock factory
// ---------------------------------------------------------------------------

/** Build a chainable Dexie WhereClause / Collection mock backed by `rows`. */
function makeChain(rows: Record<string, unknown>[]) {
  const chain = {
    between: vi.fn().mockReturnThis(),
    equals: vi.fn().mockReturnThis(),
    each: vi.fn(async (cb: (row: Record<string, unknown>) => void) => {
      rows.forEach(cb);
    }),
    last: vi.fn(async () => (rows.length > 0 ? rows[rows.length - 1] : null)),
    toArray: vi.fn(async () => [...rows]),
    delete: vi.fn(async () => rows.length),
    primaryKeys: vi.fn(async () => rows.map((_, i) => `key_${i}`)),
    count: vi.fn(async () => rows.length),
  };
  return chain;
}

/** Create a mock Dexie table that delegates `.where()` to a chain. */
function makeTable(rows: Record<string, unknown>[] = []) {
  const chain = makeChain(rows);
  const table = {
    where: vi.fn().mockReturnValue(chain),
    get: vi.fn(async () => null),
    put: vi.fn(async () => undefined),
    bulkPut: vi.fn(async () => undefined),
    bulkDelete: vi.fn(async () => undefined),
    count: vi.fn(async () => rows.length),
    _chain: chain,
    _rows: rows,
  };
  return table;
}

/** Create a full mock db with all tables DataManager touches. */
function makeDb(overrides: Record<string, unknown> = {}) {
  const db: Record<string, unknown> = {
    uploads: makeTable(),
    approvals: makeTable(),
    approvals_detail: makeTable(),
    notes: makeTable(),
    completed_years: makeTable(),
    hourly_stats: makeTable(),
    piestats: makeTable(),
    grass_settings: makeTable(),
    transaction: vi.fn(
      async (_mode: string, _tables: unknown[], cb: () => Promise<void>) => {
        await cb();
      },
    ),
    ...overrides,
  };
  return db;
}

/** Create a mock RateLimitedFetch. */
function makeRateLimiter(
  fetchImpl?: (
    url: string,
  ) => Promise<{ok: boolean; status: number; json: () => Promise<unknown>}>,
) {
  const defaultFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => [],
  });
  return {
    fetch: vi.fn(fetchImpl ?? defaultFetch),
    getRequestCount: vi.fn(() => 0),
    backoffRemainingMs: vi.fn(() => 0),
  };
}

/** A standard test user. */
function makeUser(overrides: Partial<TargetUser> = {}): TargetUser {
  return {
    name: 'test_user',
    normalizedName: 'test_user',
    id: '42',
    created_at: '2020-01-01T00:00:00Z',
    joinDate: new Date('2020-01-01'),
    level_string: 'Member',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

// DataManager reads window.location.origin in the constructor
beforeEach(() => {
  vi.stubGlobal('window', {location: {origin: 'https://danbooru.donmai.us'}});
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// ---------------------------------------------------------------------------
// 1. Integrity check — remote vs local count comparison
// ---------------------------------------------------------------------------

describe('getMetricData — integrity check', () => {
  it('triggers full refetch when remote count != local count (past year uploads)', async () => {
    // Arrange: local has 5 uploads, remote says 10
    const localRows = [
      {id: '42_2023-03-15', userId: '42', date: '2023-03-15', count: 5},
    ];
    const uploadsTable = makeTable(localRows);
    const completedYears = makeTable(); // not completed
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: 10}}),
        };
      }
      // Main fetch returns empty (no new data)
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);

    // Act
    await dm.getMetricData('uploads', makeUser(), 2023);

    // Assert: deletion was triggered on the uploads table
    expect(uploadsTable._chain.delete).toHaveBeenCalled();
  });

  it('skips integrity check when year is already marked complete', async () => {
    const completedYears = makeTable();
    completedYears.get.mockResolvedValue({
      id: '42_uploads_2023',
      rule: 2,
    } as never);

    const hourlyStats = makeTable();
    const uploadsTable = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);

    await dm.getMetricData('uploads', makeUser(), 2023);

    // Remote count should NOT be fetched
    expect(rl.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/counts/posts.json'),
    );
  });

  it('skips integrity check for current year', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [],
    }));
    const dm = new DataManager(db, rl as never);

    await dm.getMetricData('uploads', makeUser(), currentYear);

    // Should not call counts endpoint for current year
    const countCalls = (rl.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c: string[]) => c[0].includes('/counts/posts.json'),
    );
    expect(countCalls.length).toBe(0);
  });

  it('skips integrity check for non-uploads metrics (approvals, notes)', async () => {
    const completedYears = makeTable();
    const hourlyStats = makeTable();
    const approvalsTable = makeTable();

    const db = makeDb({
      approvals: approvalsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [],
    }));
    const dm = new DataManager(db, rl as never);

    await dm.getMetricData('approvals', makeUser(), 2023);

    const countCalls = (rl.fetch as ReturnType<typeof vi.fn>).mock.calls.filter(
      (c: string[]) => c[0].includes('/counts/posts.json'),
    );
    expect(countCalls.length).toBe(0);
  });

  it('does not delete data when remote count matches local count', async () => {
    const localRows = [
      {id: '42_2023-06-01', userId: '42', date: '2023-06-01', count: 7},
    ];
    const uploadsTable = makeTable(localRows);
    const completedYears = makeTable();
    const hourlyStats = makeTable([
      {id: '42_uploads_2023_10', hour: 10, count: 7, until: 1},
    ]);

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: 7}}),
        };
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), 2023);

    // Deletion should NOT have been triggered
    expect(uploadsTable._chain.delete).not.toHaveBeenCalled();
  });

  it('continues gracefully when integrity check network request fails', async () => {
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        throw new Error('Network error');
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);

    // Should not throw — integrity check failure is non-fatal
    await expect(
      dm.getMetricData('uploads', makeUser(), 2023),
    ).resolves.toBeDefined();
  });

  it('keeps the year when the remote count comes back null (DA-20)', async () => {
    // A null count used to read as 0, differ from the local sum, and wipe
    // the whole year's rows for a refetch. It means "unknown": skip.
    const localRows = [
      {id: '42_2023-03-15', userId: '42', date: '2023-03-15', count: 5},
    ];
    const uploadsTable = makeTable(localRows);
    const db = makeDb({
      uploads: uploadsTable,
      completed_years: makeTable(),
      hourly_stats: makeTable([
        {id: '42_uploads_2023_10', hour: 10, count: 5, until: 1},
      ]),
    });
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: null}}),
        };
      }
      return {ok: true, status: 200, json: async () => []};
    });
    const dm = new DataManager(db, rl as never);

    await dm.getMetricData('uploads', makeUser(), 2023);

    expect(uploadsTable._chain.delete).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 2. User ID validation during aggregation
// ---------------------------------------------------------------------------

describe('getMetricData — user ID validation', () => {
  it('filters out items with mismatched user IDs during aggregation', async () => {
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const currentYear = new Date().getFullYear();
    // Only return data for the first page request; subsequent pages return empty
    // to avoid duplication from the 5-page parallel batch.
    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {uploader_id: 42, created_at: `${currentYear}-05-10T12:00:00Z`},
              {uploader_id: 99, created_at: `${currentYear}-05-10T13:00:00Z`}, // wrong user
              {uploader_id: 42, created_at: `${currentYear}-05-11T10:00:00Z`},
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    const user = makeUser({id: '42'});

    await dm.getMetricData('uploads', user, currentYear);

    const bulkPutCalls = uploadsTable.bulkPut.mock.calls as unknown[][];
    expect(bulkPutCalls.length).toBeGreaterThan(0);
    const written = bulkPutCalls[0][0] as Array<{date: string; count: number}>;
    const may10 = written.find(r => r.date === `${currentYear}-05-10`);
    const may11 = written.find(r => r.date === `${currentYear}-05-11`);
    // May 10 should have count=1 (not 2), mismatched ID filtered out
    expect(may10?.count).toBe(1);
    expect(may11?.count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 3. Hourly stats delta merge — no double counting
// ---------------------------------------------------------------------------

describe('getMetricData — hourly stats delta merge', () => {
  it('does not double-count hours for data in the overlap buffer period', async () => {
    const currentYear = new Date().getFullYear();

    // The hour as written in the timestamp, whatever the runner's time zone
    // (T-702).
    const overlapTimestamp = `${currentYear}-05-10T12:30:00Z`;
    const newTimestamp = `${currentYear}-05-11T14:00:00Z`;
    const overlapLocalHour = 12;
    const newLocalHour = 14;

    // Existing cached data: last entry is May 10
    const localRows = [
      {
        id: `42_${currentYear}-05-10`,
        userId: '42',
        date: `${currentYear}-05-10`,
        count: 3,
      },
    ];
    const uploadsTable = makeTable(localRows);
    const completedYears = makeTable();

    // Existing hourly stats: overlapLocalHour has 3 counts
    const existingHourly = [
      {
        id: `42_uploads_${currentYear}_${String(overlapLocalHour).padStart(2, '0')}`,
        userId: '42',
        metric: 'uploads',
        year: currentYear,
        hour: overlapLocalHour,
        count: 3,
      },
    ];
    const hourlyStats = makeTable(existingHourly);

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              // Overlapping: same date as lastEntry — should NOT increment hourly
              {uploader_id: 42, created_at: overlapTimestamp},
              // New data: after lastEntry date — SHOULD increment hourly
              {uploader_id: 42, created_at: newTimestamp},
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), currentYear);

    const hourlyPutCalls = hourlyStats.bulkPut.mock.calls as unknown[][];
    expect(hourlyPutCalls.length).toBeGreaterThan(0);
    const hourlyData = hourlyPutCalls[0][0] as Array<{
      hour: number;
      count: number;
    }>;

    const overlapEntry = hourlyData.find(h => h.hour === overlapLocalHour);
    const newEntry = hourlyData.find(h => h.hour === newLocalHour);
    // Overlap hour: loaded 3 from DB, overlap data NOT added → still 3
    expect(overlapEntry?.count).toBe(3);
    // New hour: new data → 1
    expect(newEntry?.count).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// 4. Year completion marking
// ---------------------------------------------------------------------------

describe('getMetricData — year completion', () => {
  it('marks past year as complete after successful fetch', async () => {
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    // Return matching remote count so integrity check passes
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: 0}}),
        };
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), 2023);

    // completed_years.put should have been called
    expect(completedYears.put).toHaveBeenCalledWith(
      expect.objectContaining({
        id: '42_uploads_2023',
        userId: '42',
        metric: 'uploads',
        year: 2023,
      }),
    );
  });

  it('does NOT mark current year as complete', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [],
    }));

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), currentYear);

    // completed_years.put should NOT have been called for current year
    const putCalls = completedYears.put.mock.calls;
    const currentYearPut = putCalls.find(
      (c: unknown[]) => (c[0] as {year: number}).year === currentYear,
    );
    expect(currentYearPut).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 5. 3-day safety buffer
// ---------------------------------------------------------------------------

describe('getMetricData — 3-day safety buffer', () => {
  it('applies 3-day rollback when fetching incrementally for current year', async () => {
    const currentYear = new Date().getFullYear();
    // Cached data up to May 15
    const localRows = [
      {
        id: `42_${currentYear}-05-15`,
        userId: '42',
        date: `${currentYear}-05-15`,
        count: 2,
      },
    ];
    const uploadsTable = makeTable(localRows);
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const fetchedUrls: string[] = [];
    const rl = makeRateLimiter(async (url: string) => {
      fetchedUrls.push(url);
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), currentYear);

    // The fetch URL should contain a date 3 days before May 15 = May 12
    const postsFetch = fetchedUrls.find(u => u.includes('/posts.json'));
    expect(postsFetch).toBeDefined();
    expect(postsFetch).toContain(`${currentYear}-05-12`);
  });

  it('caps delta fetch end at today+2 days so TZ-ahead uploads are included', async () => {
    // Regression for the timezone bug where the upper bound was computed
    // as tomorrow-in-UTC. Danbooru's `date:A...B` is upper-bound-exclusive
    // and evaluated in the user's configured timezone, so when that TZ is
    // ahead of UTC (e.g. KST = UTC+9) today's uploads fell outside the
    // fetch range and never made it into the local cache.
    const now = new Date();
    const currentYear = now.getFullYear();

    // Cached data: a recent day so the delta path is taken
    const lastDate = new Date(now);
    lastDate.setDate(lastDate.getDate() - 1);
    const lastDateStr = lastDate.toISOString().slice(0, 10);

    const localRows = [
      {
        id: `42_${lastDateStr}`,
        userId: '42',
        date: lastDateStr,
        count: 1,
      },
    ];
    const uploadsTable = makeTable(localRows);
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const fetchedUrls: string[] = [];
    const rl = makeRateLimiter(async (url: string) => {
      fetchedUrls.push(url);
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), currentYear);

    const postsFetch = fetchedUrls.find(u => u.includes('/posts.json'));
    expect(postsFetch).toBeDefined();

    // Extract the `date:...END` upper bound from the tags query.
    const decoded = decodeURIComponent(postsFetch!);
    const m = decoded.match(/date:[^ &]*\.\.\.(\d{4}-\d{2}-\d{2})/);
    expect(m).not.toBeNull();
    const endDate = m![1];

    const tomorrow = new Date(now);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const tomorrowStr = tomorrow.toISOString().slice(0, 10);

    // Must be STRICTLY after tomorrow-in-UTC so that "today" in any
    // reasonable Danbooru TZ (up to UTC+14) is still captured despite
    // the exclusive upper bound.
    expect(endDate > tomorrowStr).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 6. clearCache
// ---------------------------------------------------------------------------

describe('clearCache', () => {
  it('deletes entries for the target user from all relevant tables', async () => {
    const tables = [
      'uploads',
      'approvals',
      'approvals_detail',
      'notes',
      'completed_years',
      'hourly_stats',
    ] as const;

    const mockTables: Record<string, ReturnType<typeof makeTable>> = {};
    for (const name of tables) {
      mockTables[name] = makeTable([{id: '42_data', userId: '42'}]);
    }

    const db = makeDb(mockTables);
    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);

    const result = await dm.clearCache('uploads', makeUser());

    expect(result).toBe(true);
    for (const name of tables) {
      expect(mockTables[name].bulkDelete).toHaveBeenCalled();
    }
  });

  it('returns false on database error', async () => {
    const uploadsTable = makeTable();
    uploadsTable.where.mockImplementation(() => {
      throw new Error('DB error');
    });

    const db = makeDb({uploads: uploadsTable});
    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);

    const result = await dm.clearCache('uploads', makeUser());
    expect(result).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 8. checkYearCompletion / markYearComplete
// ---------------------------------------------------------------------------

describe('checkYearCompletion', () => {
  it('returns true when record exists', async () => {
    const completedYears = makeTable();
    completedYears.get.mockResolvedValue({
      id: '42_uploads_2023',
      rule: 2,
    } as never);

    const db = makeDb({completed_years: completedYears});
    const dm = new DataManager(db, makeRateLimiter() as never);

    expect(await dm.checkYearCompletion('42', 'uploads', 2023)).toBe(true);
  });

  it('does not trust a year completed before v10 (no rule)', async () => {
    const completedYears = makeTable();
    completedYears.get.mockResolvedValue({id: '42_notes_2023'} as never);
    const dm = new DataManager(
      makeDb({completed_years: completedYears}),
      makeRateLimiter() as never,
    );
    expect(await dm.checkYearCompletion('42', 'notes', 2023)).toBe(false);
  });

  it('returns false when record does not exist', async () => {
    const completedYears = makeTable();
    completedYears.get.mockResolvedValue(null);

    const db = makeDb({completed_years: completedYears});
    const dm = new DataManager(db, makeRateLimiter() as never);

    expect(await dm.checkYearCompletion('42', 'uploads', 2023)).toBe(false);
  });

  it('returns false on db error (fail-open)', async () => {
    const completedYears = makeTable();
    completedYears.get.mockRejectedValue(new Error('DB error'));

    const db = makeDb({completed_years: completedYears});
    const dm = new DataManager(db, makeRateLimiter() as never);

    expect(await dm.checkYearCompletion('42', 'uploads', 2023)).toBe(false);
  });
});

describe('markYearComplete', () => {
  it('stores the correct compound key', async () => {
    const completedYears = makeTable();
    const db = makeDb({completed_years: completedYears});
    const dm = new DataManager(db, makeRateLimiter() as never);

    await dm.markYearComplete('42', 'uploads', 2023);

    expect(completedYears.put).toHaveBeenCalledWith(
      expect.objectContaining({
        id: '42_uploads_2023',
        userId: '42',
        metric: 'uploads',
        year: 2023,
      }),
    );
  });
});

// ---------------------------------------------------------------------------
// 9. fetchRemoteCount
// ---------------------------------------------------------------------------

describe('fetchRemoteCount', () => {
  it('parses counts.posts from response', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => ({counts: {posts: 123}}),
    }));
    const dm = new DataManager(makeDb(), rl as never);

    expect(
      await dm.fetchRemoteCount('user:test date:2023-01-01...2024-01-01'),
    ).toBe(123);
  });

  it('throws CountUnavailableError when the response has no counts', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => ({}),
    }));
    const dm = new DataManager(makeDb(), rl as never);

    await expect(dm.fetchRemoteCount('user:test')).rejects.toBeInstanceOf(
      CountUnavailableError,
    );
  });

  it('throws CountUnavailableError on a null count (server timed out), never 0', async () => {
    // Danbooru answers HTTP 200 {"counts":{"posts":null}} when it cannot
    // finish the count in time, and caches that null for 5 minutes.
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => ({counts: {posts: null}}),
    }));
    const dm = new DataManager(makeDb(), rl as never);

    await expect(dm.fetchRemoteCount('user:test')).rejects.toBeInstanceOf(
      CountUnavailableError,
    );
  });

  it('still returns a real 0', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => ({counts: {posts: 0}}),
    }));
    const dm = new DataManager(makeDb(), rl as never);

    expect(await dm.fetchRemoteCount('user:test')).toBe(0);
  });

  it('throws on HTTP error', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: false,
      status: 500,
      json: async () => ({}),
    }));
    const dm = new DataManager(makeDb(), rl as never);

    await expect(dm.fetchRemoteCount('user:test')).rejects.toThrow('HTTP 500');
  });
});

// ---------------------------------------------------------------------------
// 10. fetchAllPages — pagination and stop conditions
// ---------------------------------------------------------------------------

describe('fetchAllPages', () => {
  it('stops when an empty page is returned', async () => {
    let callCount = 0;
    const rl = makeRateLimiter(async () => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: true,
          status: 200,
          json: async () => [{created_at: '2023-05-01T00:00:00Z'}],
        };
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(makeDb(), rl as never);
    const items = await dm.fetchAllPages('/posts.json', {limit: 200}, null);

    expect(items).toHaveLength(1);
  });

  it('stops when page has fewer items than limit', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        {created_at: '2023-05-01T00:00:00Z'},
        {created_at: '2023-05-02T00:00:00Z'},
      ],
    }));

    const dm = new DataManager(makeDb(), rl as never);
    const items = await dm.fetchAllPages('/posts.json', {limit: 200}, null);

    // Page 1 alone first (T-604): 2 items < limit 200, so it was the last.
    // A full fetch used to ask 5 pages at once here.
    expect(items).toHaveLength(2);
    expect(rl.fetch).toHaveBeenCalledTimes(1);
  });

  it('asks 5 pages at a time after a full first page (T-604)', async () => {
    const full = Array.from({length: 200}, () => ({created_at: 'x'}));
    const rl = makeRateLimiter(async (url: string) => {
      const page = Number(new URLSearchParams(url.split('?')[1]).get('page'));
      return {
        ok: true,
        status: 200,
        json: async () => (page === 1 ? full : page === 2 ? [{}] : []),
      };
    });
    vi.useFakeTimers();
    try {
      const dm = new DataManager(makeDb(), rl as never);
      const promise = dm.fetchAllPages('/posts.json', {limit: 200}, null);
      await vi.runAllTimersAsync();

      expect(await promise).toHaveLength(201);
      // Page 1, then pages 2–6 together.
      expect(rl.fetch).toHaveBeenCalledTimes(6);
    } finally {
      vi.useRealTimers();
    }
  });

  it('respects stopDate in desc direction', async () => {
    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [
        {created_at: '2023-12-01T00:00:00Z'},
        {created_at: '2023-06-15T00:00:00Z'},
        {created_at: '2023-01-01T00:00:00Z'}, // before stopDate
      ],
    }));

    const dm = new DataManager(makeDb(), rl as never);
    const items = await dm.fetchAllPages(
      '/posts.json',
      {limit: 200},
      '2023-03-01',
      'created_at',
      'desc',
    );

    // Should include items on or after 2023-03-01 only
    const dates = items.map(i => (i['created_at'] as string).slice(0, 10));
    for (const d of dates) {
      expect(d >= '2023-03-01').toBe(true);
    }
  });

  it('retries on 429 with exponential backoff', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const rl = makeRateLimiter(async () => {
      attempts++;
      if (attempts <= 2) {
        return {ok: false, status: 429, json: async () => ({})};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(makeDb(), rl as never);
    const promise = dm.fetchAllPages('/posts.json', {limit: 200}, null);

    // Run through retries
    await vi.runAllTimersAsync();
    const items = await promise;

    expect(items).toHaveLength(0);
    // Should have retried
    expect(attempts).toBeGreaterThan(1);
    vi.useRealTimers();
  });
});

// ---------------------------------------------------------------------------
// 11. getMetricData — returns correct structure
// ---------------------------------------------------------------------------

describe('getMetricData — return value structure', () => {
  it('returns { daily, hourly } with correct types', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async () => ({
      ok: true,
      status: 200,
      json: async () => [],
    }));

    const dm = new DataManager(db, rl as never);
    const result = await dm.getMetricData('uploads', makeUser(), currentYear);

    expect(result).toHaveProperty('daily');
    expect(result).toHaveProperty('hourly');
    expect(typeof result.daily).toBe('object');
    expect(Array.isArray(result.hourly)).toBe(true);
    expect(result.hourly).toHaveLength(24);
  });

  it('returns empty MetricData for unknown metric', async () => {
    const db = makeDb();
    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);

    const result = await dm.getMetricData(
      'unknown' as Metric,
      makeUser(),
      2023,
    );
    expect(result).toEqual({});
  });
});

// ---------------------------------------------------------------------------
// 12. getMetricData — metric routing (approvals & notes endpoints)
// ---------------------------------------------------------------------------

describe('getMetricData — metric routing', () => {
  it('approvals: fetches /post_approvals.json with search[user_id]', async () => {
    const approvalsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      approvals: approvalsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const fetchedUrls: string[] = [];
    const rl = makeRateLimiter(async (url: string) => {
      fetchedUrls.push(url);
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('approvals', makeUser({id: '42'}), 2023);

    const approvalsFetch = fetchedUrls.find(u =>
      u.includes('/post_approvals.json'),
    );
    expect(approvalsFetch).toBeDefined();
    expect(approvalsFetch).toContain('search%5Buser_id%5D=42');
    // Must NOT call /counts/posts.json for approvals
    const countCalls = fetchedUrls.filter(u =>
      u.includes('/counts/posts.json'),
    );
    expect(countCalls).toHaveLength(0);
  });

  it('notes: fetches /note_versions.json with search[updater_id]', async () => {
    const notesTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      notes: notesTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const fetchedUrls: string[] = [];
    const rl = makeRateLimiter(async (url: string) => {
      fetchedUrls.push(url);
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('notes', makeUser({id: '42'}), 2023);

    const notesFetch = fetchedUrls.find(u => u.includes('/note_versions.json'));
    expect(notesFetch).toBeDefined();
    expect(notesFetch).toContain('search%5Bupdater_id%5D=42');
    // Must NOT call /counts/posts.json for notes
    const countCalls = fetchedUrls.filter(u =>
      u.includes('/counts/posts.json'),
    );
    expect(countCalls).toHaveLength(0);
  });

  it('notes: throws when userInfo.id is missing', async () => {
    const db = makeDb();
    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);

    await expect(
      dm.getMetricData('notes', makeUser({id: undefined}), 2023),
    ).rejects.toThrow('User ID required for Notes');
  });

  it('approvals: writes detail rows to approvals_detail when post_id present', async () => {
    const approvalsTable = makeTable();
    const approvalsDetail = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();
    const currentYear = new Date().getFullYear();

    const db = makeDb({
      approvals: approvalsTable,
      approvals_detail: approvalsDetail,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/post_approvals.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                user_id: 42,
                post_id: 101,
                created_at: `${currentYear}-06-10T10:00:00Z`,
              },
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('approvals', makeUser({id: '42'}), currentYear);

    // approvals_detail should have been written
    expect(approvalsDetail.bulkPut).toHaveBeenCalled();
    const detailCalls = approvalsDetail.bulkPut.mock.calls as unknown[][];
    const detailRows = (detailCalls[0][0] as Array<{post_list: number[]}>)[0];
    expect(detailRows.post_list).toContain(101);
  });
});

// ---------------------------------------------------------------------------
// 13. getMetricData — onProgress callback
// ---------------------------------------------------------------------------

describe('getMetricData — onProgress callback', () => {
  it('invokes onProgress with monotonically increasing counts across pages', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    let pageCallCount = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageCallCount++;
        if (pageCallCount === 1) {
          return {
            ok: true,
            status: 200,
            json: async () =>
              Array.from({length: 200}, (_, i) => ({
                uploader_id: 42,
                created_at: `${currentYear}-06-${String((i % 28) + 1).padStart(2, '0')}T10:00:00Z`,
              })),
          };
        }
        if (pageCallCount === 2) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                uploader_id: 42,
                created_at: `${currentYear}-07-01T10:00:00Z`,
              },
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const progressValues: number[] = [];
    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser(), currentYear, count => {
      progressValues.push(count);
    });

    // Progress must have been called at least once
    expect(progressValues.length).toBeGreaterThan(0);
    // Values must be non-decreasing
    for (let i = 1; i < progressValues.length; i++) {
      expect(progressValues[i]).toBeGreaterThanOrEqual(progressValues[i - 1]);
    }
  });
});

// ---------------------------------------------------------------------------
// 14. getMetricData — bulkPut into the correct table
// ---------------------------------------------------------------------------

describe('getMetricData — bulkPut target table', () => {
  it('writes aggregated daily rows to uploads table for metric=uploads', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                uploader_id: 42,
                created_at: `${currentYear}-08-05T09:00:00Z`,
              },
              {
                uploader_id: 42,
                created_at: `${currentYear}-08-05T15:00:00Z`,
              },
              {
                uploader_id: 42,
                created_at: `${currentYear}-08-06T12:00:00Z`,
              },
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser({id: '42'}), currentYear);

    expect(uploadsTable.bulkPut).toHaveBeenCalled();
    const bulkCalls1 = uploadsTable.bulkPut.mock.calls as unknown[][];
    const writtenRows = bulkCalls1[0][0] as Array<{
      date: string;
      count: number;
      userId: string;
    }>;
    const aug5 = writtenRows.find(r => r.date === `${currentYear}-08-05`);
    const aug6 = writtenRows.find(r => r.date === `${currentYear}-08-06`);
    // Two items on Aug 5 should be summed
    expect(aug5?.count).toBe(2);
    expect(aug6?.count).toBe(1);
    expect(aug5?.userId).toBe('42');
  });

  it('writes to notes table (not uploads) for metric=notes', async () => {
    const currentYear = new Date().getFullYear();
    const notesTable = makeTable();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      notes: notesTable,
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/note_versions.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                updater_id: 42,
                created_at: `${currentYear}-09-01T10:00:00Z`,
              },
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('notes', makeUser({id: '42'}), currentYear);

    expect(notesTable.bulkPut).toHaveBeenCalled();
    expect(uploadsTable.bulkPut).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 15. getMetricData — fetchRemoteCount=0 for past year (no-op path)
// ---------------------------------------------------------------------------

describe('getMetricData — fetchRemoteCount returns 0', () => {
  it('does not delete rows when both remote and local counts are 0', async () => {
    const uploadsTable = makeTable(); // empty local
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: 0}}),
        };
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    const result = await dm.getMetricData('uploads', makeUser(), 2023);

    // Deletion should NOT fire when both counts are 0
    expect(uploadsTable._chain.delete).not.toHaveBeenCalled();
    // Function returns cleanly
    expect(result).toHaveProperty('daily');
    expect(result).toHaveProperty('hourly');
  });
});

// ---------------------------------------------------------------------------
// 16. getMetricData — multiple pages, same date summed
// ---------------------------------------------------------------------------

describe('getMetricData — multi-page aggregation', () => {
  it('sums counts across two pages for the same date', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    // Return a full page (200) on page 1 and a partial page on page 2,
    // both with the same date so they collapse in the aggregation map
    let pageCallCount = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageCallCount++;
        if (pageCallCount === 1) {
          // 200 items (full page) — triggers a second batch
          return {
            ok: true,
            status: 200,
            json: async () =>
              Array.from({length: 200}, () => ({
                uploader_id: 42,
                created_at: `${currentYear}-10-01T10:00:00Z`,
              })),
          };
        }
        if (pageCallCount <= 5) {
          // Pages 2-5 in the same parallel batch each return 3 items
          return {
            ok: true,
            status: 200,
            json: async () => [
              {
                uploader_id: 42,
                created_at: `${currentYear}-10-01T11:00:00Z`,
              },
              {
                uploader_id: 42,
                created_at: `${currentYear}-10-01T12:00:00Z`,
              },
              {
                uploader_id: 42,
                created_at: `${currentYear}-10-01T13:00:00Z`,
              },
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser({id: '42'}), currentYear);

    expect(uploadsTable.bulkPut).toHaveBeenCalled();
    const bulkCalls2 = uploadsTable.bulkPut.mock.calls as unknown[][];
    const writtenRows = bulkCalls2[0][0] as Array<{
      date: string;
      count: number;
    }>;
    const oct1 = writtenRows.find(r => r.date === `${currentYear}-10-01`);
    // Must have at least 200 (from page 1) plus the items from pages 2-5
    expect(oct1?.count).toBeGreaterThanOrEqual(200);
  });
});

// ---------------------------------------------------------------------------
// 17. getMetricData — hourly accumulation
// ---------------------------------------------------------------------------

describe('getMetricData — hourly stats accumulation', () => {
  it('accumulates multiple items in the same hour into the same index', async () => {
    const currentYear = new Date().getFullYear();
    const uploadsTable = makeTable();
    const completedYears = makeTable();
    const hourlyStats = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    // All items at 10:xx (the hour as written, T-702)
    const ts1 = `${currentYear}-11-10T10:00:00Z`;
    const ts2 = `${currentYear}-11-10T10:30:00Z`;
    const ts3 = `${currentYear}-11-10T10:45:00Z`;
    // Different hour
    const ts4 = `${currentYear}-11-10T15:00:00Z`;
    const hourOf10 = 10;
    const hourOf15 = 15;

    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/posts.json')) {
        pageHit++;
        if (pageHit === 1) {
          return {
            ok: true,
            status: 200,
            json: async () => [
              {uploader_id: 42, created_at: ts1},
              {uploader_id: 42, created_at: ts2},
              {uploader_id: 42, created_at: ts3},
              {uploader_id: 42, created_at: ts4},
            ],
          };
        }
        return {ok: true, status: 200, json: async () => []};
      }
      return {ok: true, status: 200, json: async () => []};
    });

    const dm = new DataManager(db, rl as never);
    await dm.getMetricData('uploads', makeUser({id: '42'}), currentYear);

    expect(hourlyStats.bulkPut).toHaveBeenCalled();
    const hourlyCalls = hourlyStats.bulkPut.mock.calls as unknown[][];
    const hourlyRows = hourlyCalls[0][0] as Array<{
      hour: number;
      count: number;
    }>;
    const slot10 = hourlyRows.find(r => r.hour === hourOf10);
    const slot15 = hourlyRows.find(r => r.hour === hourOf15);
    // 3 items at the same hour
    expect(slot10?.count).toBe(3);
    // 1 item at the other hour
    expect(slot15?.count).toBe(1);
  });

  it('counts the hour as written, not on the browser clock (T-702)', async () => {
    const currentYear = new Date().getFullYear();
    const hourlyStats = makeTable();
    const db = makeDb({
      uploads: makeTable(),
      completed_years: makeTable(),
      hourly_stats: hourlyStats,
    });
    // One instant written in two zones. On the browser clock both would land
    // in the same hour, whatever the runner's zone.
    let pageHit = 0;
    const rl = makeRateLimiter(async () => {
      pageHit++;
      const items =
        pageHit === 1
          ? [
              {
                uploader_id: 42,
                created_at: `${currentYear}-03-15T09:30:00+09:00`,
              },
              {uploader_id: 42, created_at: `${currentYear}-03-15T00:30:00Z`},
            ]
          : [];
      return {ok: true, status: 200, json: async () => items};
    });

    await new DataManager(db, rl as never).getMetricData(
      'uploads',
      makeUser({id: '42'}),
      currentYear,
    );

    const rows = (
      hourlyStats.bulkPut.mock.calls as unknown[][]
    )[0][0] as Array<{
      hour: number;
      count: number;
    }>;
    expect(rows.filter(r => r.count > 0)).toEqual([
      expect.objectContaining({hour: 0, count: 1}),
      expect.objectContaining({hour: 9, count: 1}),
    ]);
  });

  it('loads existing hourly stats from DB when year is already complete', async () => {
    const completedYears = makeTable();
    completedYears.get.mockResolvedValue({
      id: '42_uploads_2022',
      rule: 2,
    } as never);

    const existingHourly = Array.from({length: 24}, (_, h) => ({
      id: `42_uploads_2022_${String(h).padStart(2, '0')}`,
      userId: '42',
      metric: 'uploads',
      year: 2022,
      hour: h,
      count: h + 1, // count = hour+1 for easy verification
    }));
    const hourlyStats = makeTable(existingHourly);
    const uploadsTable = makeTable();

    const db = makeDb({
      uploads: uploadsTable,
      completed_years: completedYears,
      hourly_stats: hourlyStats,
    });

    const rl = makeRateLimiter();
    const dm = new DataManager(db, rl as never);
    const result = await dm.getMetricData('uploads', makeUser(), 2022);

    // Result hourly array should reflect the cached DB values
    expect(result.hourly).toHaveLength(24);
    // Hour 0 should have count=1, hour 5 should have count=6, etc.
    expect(result.hourly[0]).toBe(1);
    expect(result.hourly[5]).toBe(6);
  });
});

// ---------------------------------------------------------------------------
// v9.6: getStats(key, userId, maxAgeMs?) — count-cache TTL behaviour
// ---------------------------------------------------------------------------

describe('getStats — maxAgeMs TTL guard (v9.6)', () => {
  function buildDm(record: Record<string, unknown> | null) {
    const piestats = makeTable();
    piestats.get.mockResolvedValue(record as never);
    const db = makeDb({piestats});
    const rl = makeRateLimiter();
    return new DataManager(db, rl as never);
  }

  it('returns the cached data when no maxAgeMs is supplied (legacy path)', async () => {
    const dm = buildDm({
      key: 'copyright_dist',
      userId: 42,
      data: {tags: ['a', 'b']},
      updated_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
    });
    const result = await dm.getStats('copyright_dist', 42);
    expect(result).toEqual({tags: ['a', 'b']});
  });

  it('returns the cached data when age is within maxAgeMs', async () => {
    const dm = buildDm({
      key: 'copyright_dist',
      userId: 42,
      data: {ok: true},
      // 5 minutes old
      updated_at: new Date(Date.now() - 5 * 60_000).toISOString(),
    });
    const result = await dm.getStats('copyright_dist', 42, 10 * 60_000);
    expect(result).toEqual({ok: true});
  });

  it('returns null when age exceeds maxAgeMs', async () => {
    const dm = buildDm({
      key: 'copyright_dist',
      userId: 42,
      data: {ok: true},
      // 15 minutes old, TTL 10 min → expired
      updated_at: new Date(Date.now() - 15 * 60_000).toISOString(),
    });
    const result = await dm.getStats('copyright_dist', 42, 10 * 60_000);
    expect(result).toBeNull();
  });

  it('returns null on a future-dated updated_at (clock skew)', async () => {
    const dm = buildDm({
      key: 'copyright_dist',
      userId: 42,
      data: {ok: true},
      updated_at: new Date(Date.now() + 60_000).toISOString(),
    });
    const result = await dm.getStats('copyright_dist', 42, 10 * 60_000);
    expect(result).toBeNull();
  });

  it('returns null when the record is missing entirely', async () => {
    const dm = buildDm(null);
    const result = await dm.getStats('copyright_dist', 42, 10 * 60_000);
    expect(result).toBeNull();
  });

  it('returns the cached data when updated_at is absent (legacy record, maxAgeMs ignored)', async () => {
    const dm = buildDm({
      key: 'copyright_dist',
      userId: 42,
      data: {legacy: true},
      // no updated_at field at all
    });
    const result = await dm.getStats('copyright_dist', 42, 10 * 60_000);
    expect(result).toEqual({legacy: true});
  });
});

// ---------------------------------------------------------------------------
// sumDailyCounts — the range read behind January's month-over-month
// ---------------------------------------------------------------------------
//
// grass-prev-month resolves last December from this, and its own spec stubs
// it out — so nothing exercised the key arithmetic. Daily rows are keyed
// `${userId}_${date}`, which makes a date range a *string* prefix scan; the
// tests below use a range mock that really compares keys rather than
// recording the call, because the failure modes here are all off-by-a-
// character.

/** A daily table whose range read rejects, for the fail-soft path. Lives at
 *  module scope so the nested-callback depth stays inside the T-26 cap. */
function makeFailingRangeTable() {
  const toArray = async () => {
    throw new Error('IDB unavailable');
  };
  const between = () => ({toArray});
  return {where: () => ({between})};
}

describe('sumDailyCounts', () => {
  /**
   * A table whose `.between()` actually filters, so bound inclusivity and
   * prefix behaviour are observable rather than merely asserted-upon.
   */
  function makeRangeTable(rows: Array<{id: string; count: number}>) {
    const between = vi.fn(
      (
        lower: string,
        upper: string,
        incLower: boolean = true,
        incUpper: boolean = true,
      ) => ({
        toArray: vi.fn(async () =>
          rows.filter(r => {
            const aboveLower = incLower ? r.id >= lower : r.id > lower;
            const belowUpper = incUpper ? r.id <= upper : r.id < upper;
            return aboveLower && belowUpper;
          }),
        ),
      }),
    );
    return {where: vi.fn(() => ({between})), _between: between};
  }

  function managerFor(table: unknown): DataManager {
    return new DataManager(
      {uploads: table} as never,
      makeRateLimiter() as never,
    );
  }

  it('sums the rows inside an inclusive date range', async () => {
    const table = makeRangeTable([
      {id: '42_2025-11-30', count: 100}, // day before — excluded
      {id: '42_2025-12-01', count: 1}, // lower bound — included
      {id: '42_2025-12-15', count: 2},
      {id: '42_2025-12-31', count: 4}, // upper bound — included
      {id: '42_2026-01-01', count: 200}, // day after — excluded
    ]);

    const total = await managerFor(table).sumDailyCounts(
      'uploads',
      '42',
      '2025-12-01',
      '2025-12-31',
    );

    // Both endpoints count: a December total that silently dropped the 31st
    // would read as a plausible-but-wrong month-over-month delta.
    expect(total).toBe(7);
  });

  it('keeps the upper bound open-ended past the date string', async () => {
    // The `￿` sentinel is what lets a key carrying anything after the
    // date still fall inside the range; a bare date bound would cut it off.
    const table = makeRangeTable([
      {id: '42_2025-12-31', count: 5},
      {id: '42_2025-12-31T23:59', count: 6},
    ]);

    const total = await managerFor(table).sumDailyCounts(
      'uploads',
      '42',
      '2025-12-01',
      '2025-12-31',
    );

    expect(total).toBe(11);
    expect(table._between).toHaveBeenCalledWith(
      '42_2025-12-01',
      '42_2025-12-31￿',
      true,
      true,
    );
  });

  it("does not pick up a different user whose id starts with this one's", async () => {
    // `${userId}_${date}` is only unambiguous because '_' (95) sorts above
    // every digit (48-57), which puts 123_… below 12_… instead of inside it.
    // A separator below the digits (e.g. '-') would silently merge users.
    const table = makeRangeTable([
      {id: '1_2025-12-10', count: 1000},
      {id: '12_2025-12-10', count: 7},
      {id: '12_2025-12-20', count: 8},
      {id: '123_2025-12-10', count: 2000},
      {id: '1234_2025-12-10', count: 4000},
    ]);

    const total = await managerFor(table).sumDailyCounts(
      'uploads',
      '12',
      '2025-12-01',
      '2025-12-31',
    );

    expect(total).toBe(15);
  });

  it('reads the table the metric names', async () => {
    const uploads = makeRangeTable([{id: '42_2025-12-05', count: 3}]);
    const notes = makeRangeTable([{id: '42_2025-12-05', count: 99}]);
    const dm = new DataManager(
      {uploads, notes} as never,
      makeRateLimiter() as never,
    );

    expect(
      await dm.sumDailyCounts('notes', '42', '2025-12-01', '2025-12-31'),
    ).toBe(99);
    expect(uploads.where).not.toHaveBeenCalled();
  });

  it('returns 0 for an unknown metric instead of throwing', async () => {
    const dm = new DataManager({} as never, makeRateLimiter() as never);
    expect(
      await dm.sumDailyCounts(
        'uploads' as Metric,
        '42',
        '2025-12-01',
        '2025-12-31',
      ),
    ).toBe(0);
  });

  it('returns 0 when the read fails', async () => {
    // Callers treat 0 as "nothing cached" and fall through to their next
    // tier; a thrown error would take the whole popover down with it.
    await expect(
      managerFor(makeFailingRangeTable()).sumDailyCounts(
        'uploads',
        '42',
        '2025-12-01',
        '2025-12-31',
      ),
    ).resolves.toBe(0);
  });

  it('treats a row with no count as zero', async () => {
    const table = makeRangeTable([
      {id: '42_2025-12-01', count: 4},
      {id: '42_2025-12-02'} as {id: string; count: number},
    ]);

    await expect(
      managerFor(table).sumDailyCounts(
        'uploads',
        '42',
        '2025-12-01',
        '2025-12-31',
      ),
    ).resolves.toBe(4);
  });
});

// ---------------------------------------------------------------------------
// T-601: a year with nothing cached comes from the synced posts rows
// ---------------------------------------------------------------------------

describe('getMetricData — uploads from the synced posts (T-601)', () => {
  let storage: Map<string, string>;

  beforeEach(() => {
    storage = new Map([
      ['danbooru_grass_last_sync_42', '2026-11-15T00:00:00.000Z'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: vi.fn(),
      removeItem: vi.fn(),
    });
    vi.stubGlobal('document', {
      body: {dataset: {currentUserTimeZone: 'Seoul'}},
    });
  });

  /** The user's synced rows: 2 uploads on 2023-03-15, 1 on 2023-07-01. */
  const postRows = [
    {
      id: 1,
      uploader_id: 42,
      no: 1,
      created_at: '2023-03-15T09:30:00.000+09:00',
    },
    {
      id: 2,
      uploader_id: 42,
      no: 2,
      created_at: '2023-03-15T23:10:00.000+09:00',
    },
    {
      id: 3,
      uploader_id: 42,
      no: 3,
      created_at: '2023-07-01T01:00:00.000+09:00',
    },
  ];

  /** A table that keeps what is put into it, upserting by id. */
  function makeKeyedTable() {
    const rows: Record<string, unknown>[] = [];
    const chain = makeChain(rows);
    return {
      where: vi.fn().mockReturnValue(chain),
      get: vi.fn(async () => null),
      put: vi.fn(async () => undefined),
      bulkPut: vi.fn(async (added: Record<string, unknown>[]) => {
        for (const r of added) {
          const i = rows.findIndex(x => x.id === r.id);
          if (i >= 0) rows[i] = r;
          else rows.push(r);
        }
      }),
      _chain: chain,
      _rows: rows,
    };
  }

  function setUp(meta: Record<string, unknown> | undefined) {
    const uploads = makeKeyedTable();
    const hourly = makeKeyedTable();
    const completed = makeTable();
    const db = makeDb({
      uploads,
      hourly_stats: hourly,
      completed_years: completed,
      posts: makeTable(postRows),
      sync_meta: {get: vi.fn(async () => meta)},
    });
    let pageHit = 0;
    const rl = makeRateLimiter(async (url: string) => {
      if (url.includes('/counts/posts.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({counts: {posts: postRows.length}}),
        };
      }
      // The API path: the same posts on the first page only (numbered
      // when asked: the pages are asked together, read later).
      const hit = ++pageHit;
      return {
        ok: true,
        status: 200,
        json: async () =>
          hit === 1
            ? postRows.map(p => ({uploader_id: 42, created_at: p.created_at}))
            : [],
      };
    });
    const pages = () =>
      (rl.fetch as ReturnType<typeof vi.fn>).mock.calls
        .map((c: string[]) => c[0])
        .filter(u => !u.includes('/counts/'));
    const counts = () =>
      (rl.fetch as ReturnType<typeof vi.fn>).mock.calls
        .map((c: string[]) => c[0])
        .filter(u => u.includes('/counts/'));
    return {db, uploads, completed, rl, pages, counts};
  }

  const synced = {userId: 42, fieldsVersion: 2, timeZone: 'Seoul'};

  it('fills a past year from the rows: one count, no page', async () => {
    const {db, uploads, completed, rl, pages, counts} = setUp(synced);

    const result = await new DataManager(db, rl as never).getMetricData(
      'uploads',
      makeUser(),
      2023,
    );

    expect(pages()).toEqual([]);
    expect(counts()).toHaveLength(1);
    expect(result.daily).toEqual({'2023-03-15': 2, '2023-07-01': 1});
    expect(uploads._rows).toHaveLength(2);
    // Checked by the count, so the year is complete.
    expect(completed.put).toHaveBeenCalledWith(
      expect.objectContaining({id: '42_uploads_2023'}),
    );
  });

  it('gives the same days and hours as the API', async () => {
    const local = setUp(synced);
    const fromRows = await new DataManager(
      local.db,
      local.rl as never,
    ).getMetricData('uploads', makeUser(), 2023);

    storage.clear(); // no completed sync: the API path
    const api = setUp(synced);
    const fromApi = await new DataManager(
      api.db,
      api.rl as never,
    ).getMetricData('uploads', makeUser(), 2023);

    expect(api.pages().length).toBeGreaterThan(0);
    expect(local.pages()).toEqual([]);
    expect(fromRows.daily).toEqual(fromApi.daily);
    expect(fromRows.hourly).toEqual(fromApi.hourly);
  });

  it('pages the API when the rows were written in another time zone', async () => {
    const {db, rl, pages} = setUp({...synced, timeZone: 'Tokyo'});

    await new DataManager(db, rl as never).getMetricData(
      'uploads',
      makeUser(),
      2023,
    );

    expect(pages().length).toBeGreaterThan(0);
  });

  it('pages the API while a sync is under way or without sync state', async () => {
    const running = setUp({...synced, syncStartedAt: Date.now()});
    await new DataManager(running.db, running.rl as never).getMetricData(
      'uploads',
      makeUser(),
      2023,
    );
    expect(running.pages().length).toBeGreaterThan(0);

    const none = setUp(undefined);
    await new DataManager(none.db, none.rl as never).getMetricData(
      'uploads',
      makeUser(),
      2023,
    );
    expect(none.pages().length).toBeGreaterThan(0);
  });

  it('fetches only what followed the rows in the current year', async () => {
    const year = new Date().getFullYear();
    const today = new Date().toISOString().slice(0, 10);
    postRows.push({
      id: 4,
      uploader_id: 42,
      no: 4,
      created_at: `${today}T00:00:00.000Z`,
    });
    try {
      const {db, rl, pages} = setUp(synced);

      await new DataManager(db, rl as never).getMetricData(
        'uploads',
        makeUser(),
        year,
      );

      // A delta from the last local day, not the whole year.
      const tags = new URLSearchParams(pages()[0].split('?')[1]).get('tags');
      expect(tags).toContain('date:');
      expect(tags).not.toContain(`date:${year}-01-01...`);
    } finally {
      postRows.pop();
    }
  });
});

// ---------------------------------------------------------------------------
// T-603: Grass pages retry like the full sync's
// ---------------------------------------------------------------------------

describe('fetchAllPages — retries like the full sync (T-603)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** One page (a delta fetch asks one at a time). */
  const fetchOnePage = (dm: DataManager) =>
    dm.fetchAllPages(
      '/posts.json',
      {limit: 200},
      null,
      'created_at',
      'desc',
      null,
      true,
    );

  it('keeps asking through a run of 429s that used to fail the year', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const rl = makeRateLimiter(async () => {
      attempts++;
      return attempts <= 4
        ? {ok: false, status: 429, json: async () => ({})}
        : {ok: true, status: 200, json: async () => [{created_at: 'x'}]};
    });

    const promise = fetchOnePage(new DataManager(makeDb(), rl as never));
    await vi.runAllTimersAsync();

    expect(await promise).toHaveLength(1);
    expect(attempts).toBe(5);
  });

  it("waits out the limiter's pause before asking again", async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const rl = makeRateLimiter(async () => {
      attempts++;
      return attempts === 1
        ? {ok: false, status: 429, json: async () => ({})}
        : {ok: true, status: 200, json: async () => []};
    });
    rl.backoffRemainingMs.mockReturnValue(7000);

    const promise = fetchOnePage(new DataManager(makeDb(), rl as never));
    await vi.advanceTimersByTimeAsync(6000);
    expect(attempts).toBe(1);
    await vi.advanceTimersByTimeAsync(1500);
    expect(attempts).toBe(2);
    await promise;
  });

  it('retries a network failure but not a 4xx', async () => {
    vi.useFakeTimers();
    let attempts = 0;
    const flaky = makeRateLimiter(async () => {
      attempts++;
      if (attempts === 1) throw new TypeError('Failed to fetch');
      return {ok: true, status: 200, json: async () => []};
    });
    const ok = fetchOnePage(new DataManager(makeDb(), flaky as never));
    await vi.runAllTimersAsync();
    await ok;
    expect(attempts).toBe(2);

    let asked404 = 0;
    const missing = makeRateLimiter(async () => {
      asked404++;
      return {ok: false, status: 404, json: async () => ({})};
    });
    await expect(
      fetchOnePage(new DataManager(makeDb(), missing as never)),
    ).rejects.toThrow('HTTP 404');
    expect(asked404).toBe(1);
  });
});

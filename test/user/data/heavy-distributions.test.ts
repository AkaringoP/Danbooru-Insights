import {describe, it, expect, vi, beforeEach, afterEach} from 'vitest';
import {fetchHeavyDistributionsSwr} from '../../../src/apps/user-analytics-data';
import type {TargetUser} from '../../../src/types';

const USER = {name: 'tester', id: '42'} as TargetUser;
const ROWS = [{name: 'x', count: 1}];

const FETCHERS = {
  copyright: 'getCopyrightDistribution',
  character: 'getCharacterDistribution',
  fav_copyright: 'getFavCopyrightDistribution',
  artist: 'getArtistDistribution',
  breasts: 'getBreastsDistribution',
  hair_length: 'getHairLengthDistribution',
  hair_color: 'getHairColorDistribution',
  gender: 'getGenderDistribution',
  commentary: 'getCommentaryDistribution',
  translation: 'getTranslationDistribution',
} as const;

function makeDataManager(cachedKeys: string[]) {
  const dm: Record<string, ReturnType<typeof vi.fn>> = {
    getStats: vi.fn(async (key: string) =>
      cachedKeys.includes(key) ? ROWS : null,
    ),
  };
  for (const method of Object.values(FETCHERS)) {
    dm[method] = vi.fn(async () => ROWS);
  }
  return dm;
}

beforeEach(() => {
  vi.stubGlobal('window', {location: {origin: 'https://danbooru.donmai.us'}});
  vi.stubGlobal('localStorage', {getItem: vi.fn(() => null)});
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchHeavyDistributionsSwr — cold cache', () => {
  it('fetches only copyright and character', async () => {
    // A cold first open used to fire all nine (~250 requests for 46k posts);
    // fav copyright waited too until T-704 (~37 counts for a hidden tab).
    const dm = makeDataManager([]);

    const {distributions, revalidators} = await fetchHeavyDistributionsSwr(
      dm as never,
      USER,
      42,
      () => {},
      false,
    );

    expect(Object.keys(distributions).sort()).toEqual([
      'character',
      'copyright',
    ]);
    for (const [key, method] of Object.entries(FETCHERS)) {
      const eager = ['copyright', 'character'].includes(key);
      expect(dm[method]).toHaveBeenCalledTimes(eager ? 1 : 0);
    }
    // Lazy tabs carry no revalidator; the pie loads them on first view.
    expect(revalidators.filter(([, s]) => s !== undefined)).toEqual([]);
  });

  it('a lazy tab with a cache shows it and revalidates as before', async () => {
    const dm = makeDataManager(['gender_dist']);

    const {distributions, revalidators} = await fetchHeavyDistributionsSwr(
      dm as never,
      USER,
      42,
      () => {},
      true, // post-sync: force a revalidate starter
    );

    expect(distributions.gender).toEqual(ROWS);
    expect(dm.getGenderDistribution).not.toHaveBeenCalled();
    const gender = revalidators.find(([k]) => k === 'gender_dist');
    expect(gender?.[1]).toBeTypeOf('function');
  });

  it('fav copyright with a cache shows it at once (T-704)', async () => {
    const dm = makeDataManager(['fav_copyright_dist']);

    const {distributions} = await fetchHeavyDistributionsSwr(
      dm as never,
      USER,
      42,
      () => {},
      false,
    );

    expect(distributions.fav_copyright).toEqual(ROWS);
  });
});

describe('fetchHeavyDistributionsSwr — a Fav_Copy pie with counts missing', () => {
  const ESTIMATED = [
    {name: 'a', count: 10},
    {name: 'b', count: 4, estimated: true},
  ];
  // The stored pool: `b`'s count did not come back.
  const MISSING_COUNT = {
    candidates: [
      {name: 'a', frequency: 0.5, count: 10},
      {name: 'b', frequency: 0.2, count: null},
    ],
    total: 20,
  };
  const COUNTED = {
    ...MISSING_COUNT,
    candidates: [
      {name: 'a', frequency: 0.5, count: 10},
      {name: 'b', frequency: 0.2, count: 5},
    ],
  };
  const open = async (
    rows: unknown,
    forceRevalidate = false,
    pool: unknown = MISSING_COUNT,
  ) => {
    const dm = makeDataManager([]);
    // Within the count TTL: the same rows with or without a max age.
    dm.getStats = vi.fn(async (key: string) =>
      key === 'fav_copyright_dist'
        ? rows
        : key === 'fav_copyright_pool'
          ? pool
          : null,
    );
    const {distributions, revalidators} = await fetchHeavyDistributionsSwr(
      dm as never,
      USER,
      42,
      () => {},
      forceRevalidate,
    );
    const start = revalidators.find(([k]) => k === 'fav_copyright_dist')?.[1];
    return {dm, distributions, start};
  };

  it('is shown as cached and asks only for what is missing', async () => {
    const {dm, distributions, start} = await open(ESTIMATED);
    expect(distributions.fav_copyright).toEqual(ESTIMATED);
    expect(dm.getFavCopyrightDistribution).not.toHaveBeenCalled();
    expect(start).toBeTypeOf('function');

    const counted = [
      {name: 'a', count: 10},
      {name: 'b', count: 5},
    ];
    dm.getFavCopyrightDistribution.mockResolvedValue(counted);
    expect(await start?.()).toEqual(counted);
    // Not a forced refresh: the stored pool's missing counts only.
    expect(dm.getFavCopyrightDistribution).toHaveBeenCalledWith(USER, false);
  });

  it('reports no change when the counts are still missing', async () => {
    const {dm, start} = await open(ESTIMATED);
    dm.getFavCopyrightDistribution.mockResolvedValue(ESTIMATED);
    expect(await start?.()).toBeNull();
  });

  it('has no revalidate within the TTL when every slice was counted', async () => {
    const {start} = await open(ROWS, false, COUNTED);
    expect(start).toBeUndefined();
  });

  it('asks again when only the total is missing (no Others slice)', async () => {
    // Every slice is counted, so the slices alone do not show it.
    const {start} = await open(ROWS, false, {...COUNTED, total: null});
    expect(start).toBeTypeOf('function');
  });

  it('has no revalidate for a pie stored without its pool', async () => {
    const {start} = await open(ESTIMATED, false, null);
    expect(start).toBeUndefined();
  });

  it('is counted whole after a sync, as every pie', async () => {
    const {dm, start} = await open(ESTIMATED, true);
    await start?.();
    expect(dm.getFavCopyrightDistribution).toHaveBeenCalledWith(
      USER,
      true,
      expect.any(Function),
    );
  });
});

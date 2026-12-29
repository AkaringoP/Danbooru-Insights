// @vitest-environment jsdom
/**
 * What a tag report asks for, and when: a saved one is drawn first and
 * refreshed behind, a small tag is counted from its posts, the names of a
 * ranking come in one search.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import type {Database} from '../../src/core/database';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import type {SettingsManager} from '../../src/core/settings';
import type {DanbooruPost, TagAnalyticsMeta} from '../../src/types';

vi.mock('d3', () => ({}));

import {TagAnalyticsApp} from '../../src/apps/tag-analytics-app';
import {
  countSmallTag,
  TagAnalyticsDataService,
} from '../../src/apps/tag-analytics-data';

beforeEach(() => {
  localStorage.clear();
  document.body.dataset.currentUserLevel = '20';
  document.body.dataset.currentUserTimeZone = 'UTC';
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const json = (body: unknown, status = 200) =>
  ({
    ok: status < 400,
    status,
    headers: new Headers(),
    json: async () => body,
  }) as unknown as Response;

/** A service whose requests `answer` answers; `asked` lists them decoded. */
function makeService(answer: (url: URL) => Response, tag = 't') {
  const asked: string[] = [];
  const fetch = vi.fn(async (raw: string) => {
    const url = new URL(raw, 'https://d.test');
    asked.push(url.pathname + decodeURIComponent(url.search));
    return answer(url);
  });
  const service = new TagAnalyticsDataService(
    {} as Database,
    {fetch} as unknown as RateLimitedFetch,
    tag,
  );
  return {service, asked};
}

describe('fetchUserMapByNames', () => {
  const users = [
    {id: 1, name: 'alice', level_string: 'Member'},
    {id: 2, name: 'Bob_B', level_string: 'Gold'},
    {id: 3, name: 'c__d', level_string: 'Builder'},
  ];

  it('asks for all names at once, then alone for those not found', async () => {
    const {service, asked} = makeService(url => {
      const many = url.searchParams.get('search[name_comma]');
      if (many) {
        return json(users.filter(u => many.split(',').includes(u.name)));
      }
      // As Danbooru's: whatever the case, spaces read as underscores.
      const one = url.searchParams.get('search[name]')!.toLowerCase();
      return json(one === 'c_d' ? [users[2]] : []);
    });
    const map = await service.fetchUserMapByNames([
      'alice',
      'Bob B',
      'c_d',
      'nobody',
      'alice',
    ]);
    expect(map.get('alice')?.id).toBe(1);
    expect(map.get('Bob B')).toEqual({id: 2, name: 'Bob_B', level: 'Gold'});
    expect(map.get('c_d')?.name).toBe('c__d');
    expect(map.has('nobody')).toBe(false);
    expect(asked.map(u => u.replace(/&.*$/, ''))).toEqual([
      '/users.json?search[name_comma]=alice,Bob_B,c_d,nobody',
      '/users.json?search[name]=c_d',
      '/users.json?search[name]=nobody',
    ]);
  });

  it('falls back to one search a name when the first fails', async () => {
    const {service} = makeService(url =>
      url.searchParams.has('search[name_comma]')
        ? json({success: false}, 422)
        : json([users[0]]),
    );
    const map = await service.fetchUserMapByNames(['alice']);
    expect(map.get('alice')?.level).toBe('Member');
  });
});

describe('a small tag', () => {
  const now = Date.parse('2026-12-22T00:00:00Z');
  const post = (id: number, more: Partial<DanbooruPost> = {}) =>
    ({
      id,
      created_at: '2026-01-01T00:00:00Z',
      uploader_id: 1,
      rating: 'g',
      tag_string_general: '1girl',
      tag_string_meta: '',
      ...more,
    }) as DanbooruPost;

  it('is counted from its posts as the searches count it', () => {
    const counts = countSmallTag(
      [
        post(1),
        post(2, {is_deleted: true, tag_string_meta: 'translated'}),
        post(3, {is_banned: true}),
        post(4, {is_pending: true}),
        post(5, {
          is_flagged: true,
          tag_string_general: 'french_text',
          created_at: '2026-12-21T12:00:00Z',
        }),
        post(6, {
          tag_string_general: 'french_text',
          tag_string_meta: 'translation_request',
        }),
      ],
      now,
    );
    expect(counts).toEqual({
      status: {active: 3, banned: 1, deleted: 1, flagged: 1, pending: 1},
      translation: {translated: 1, requested: 1, untagged: 1},
      newPosts: 1,
    });
  });

  it('asks for its pages together and puts them in order', async () => {
    const all = Array.from({length: 450}, (_, i) => post(450 - i));
    const {service, asked} = makeService(url => {
      if (url.pathname === '/tags.json') {
        return json([{name: 't', category: 4, post_count: 450}]);
      }
      const page = Number(url.searchParams.get('page'));
      // An upload between two pages: the second starts with the first's last.
      const from = (page - 1) * 200 - (page > 1 ? 1 : 0);
      return json(all.slice(from, from + 200));
    });
    const stats = await service.fetchInitialStats('t');

    const ids = stats!.initialPosts!.map(p => p.id);
    expect(ids).toEqual(Array.from({length: 450}, (_, i) => i + 1));
    expect(stats!.firstPost!.id).toBe(1);
    expect(stats!.hundredthPost!.id).toBe(100);
    expect(stats!.smallTagCounts!.status.active).toBe(450);
    // The long tag strings do not end up in the saved report.
    expect(stats!.initialPosts![0]).not.toHaveProperty('tag_string_general');
    expect(asked.filter(u => u.startsWith('/posts.json'))).toHaveLength(3);
  });

  it('goes on past the pages its count promised', async () => {
    const all = Array.from({length: 410}, (_, i) => post(410 - i));
    const {service} = makeService(url => {
      if (url.pathname === '/tags.json') {
        return json([{name: 't', category: 4, post_count: 199}]);
      }
      const page = Number(url.searchParams.get('page'));
      return json(all.slice((page - 1) * 200, page * 200));
    });
    const stats = await service.fetchInitialStats('t');
    expect(stats!.initialPosts).toHaveLength(410);
  });

  it('asks one status count, for the appeals', async () => {
    const {service, asked} = makeService(() => json({counts: {posts: 2}}));
    const {status} = await countsOf([post(1)]);
    expect(await service.fetchSmallTagStatus('t', {status} as never)).toEqual({
      ...status,
      appealed: 2,
    });
    expect(asked).toEqual(['/counts/posts.json?tags=t status:appealed']);
  });

  const countsOf = async (posts: DanbooruPost[]) => countSmallTag(posts, now);
});

describe('reanalysisThreshold', () => {
  it('grows with the tag unless the viewer set one', () => {
    const {service} = makeService(() => json([]));
    expect(service.reanalysisThreshold(8_000)).toBe(50);
    expect(service.reanalysisThreshold(1_100_000)).toBe(1_100);
    service.setSyncThreshold(20);
    expect(service.reanalysisThreshold(1_100_000)).toBe(20);
  });
});

describe('opening a saved report', () => {
  const saved = (): TagAnalyticsMeta =>
    ({
      name: 't',
      category: 4,
      post_count: 5000,
      updatedAt: Date.now() - 3_600_000,
      countsUpdatedAt: Date.now() - 3_600_000,
      historyData: [{date: '2026-01-01', count: 5000, cumulative: 5000}],
      precalculatedMilestones: [],
      statusCounts: {active: 1},
      ratingCounts: {g: 1},
      newPostCount: 3,
    }) as unknown as TagAnalyticsMeta;

  function open() {
    document.body.innerHTML =
      '<div id="c-wiki-pages"><div id="a-show"><h1>t</h1></div></div>';
    const app = new TagAnalyticsApp(
      {} as Database,
      {
        getDarkMode: () => 'light',
        getSeasonalBackdrop: () => false,
      } as unknown as SettingsManager,
      't',
      {fetch: vi.fn(async () => json([]))} as unknown as RateLimitedFetch,
    );
    const ds = app.dataService;
    vi.spyOn(ds, 'cleanupOldCache').mockResolvedValue();
    vi.spyOn(ds, 'loadFromCache').mockResolvedValue(saved());
    vi.spyOn(ds, 'fetchTagData').mockResolvedValue({
      name: 't',
      category: 4,
      post_count: 5010,
    } as never);
    vi.spyOn(ds, 'fetchLatestPost').mockResolvedValue(null);
    vi.spyOn(ds, 'fetchTrendingPost').mockResolvedValue(null);
    vi.spyOn(ds, 'fetchTopArtists').mockResolvedValue(null);
    vi.spyOn(ds, 'fetchPopularPost').mockResolvedValue(null);
    vi.spyOn(ds, 'fetchRatingCounts').mockResolvedValue({g: 9});
    vi.spyOn(ds, 'fetchStatusCounts').mockResolvedValue({active: 9});
    let answer: (n: number) => void = () => {};
    vi.spyOn(ds, 'fetchNewPostCount').mockReturnValue(
      new Promise<number>(r => (answer = r)),
    );
    const save = vi.spyOn(ds, 'saveToCache').mockResolvedValue();
    const pie = vi
      .spyOn(app.chartRenderer, 'renderPieChart')
      .mockReturnValue(undefined as never);
    vi.spyOn(
      app as unknown as {_renderHistoryAndMilestones(): void},
      '_renderHistoryAndMilestones',
    ).mockReturnValue();
    const trend = () =>
      document
        .querySelector('.di-summary-stat-trend')
        ?.textContent?.replace(/\s+/g, ' ')
        .trim();
    const note = () =>
      document.getElementById('di-tag-refreshing')?.textContent;
    return {app, save, pie, trend, note, answer: (n: number) => answer(n)};
  }

  it('draws it before anything is refreshed, then the fresh parts in place', async () => {
    const {app, save, pie, trend, note, answer} = open();
    await app._fetchAndRender();

    expect(trend()).toBe('+3 (24h)');
    expect(note()).toBe('Updating…');
    expect(save).not.toHaveBeenCalled();
    const grid = document.querySelector('.di-distribution-card');

    answer(12);
    await vi.waitFor(() => expect(note()).toBe(''));

    expect(trend()).toBe('+12 (24h)');
    // The rest stands where it was: the tabs chosen, the scroll.
    expect(document.querySelector('.di-distribution-card')).toBe(grid);
    expect(pie.mock.calls.map(c => c[0])).toEqual(['status', 'status']);
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({newPostCount: 12, statusCounts: {active: 9}}),
      {refreshed: true},
    );
  });

  /** The parts of the app that analyze a tag, replaced by `finish`. */
  function analyze(app: TagAnalyticsApp) {
    let settle: {ok: () => void; no: () => void};
    const done = new Promise<void>((ok, no) => {
      settle = {ok, no: () => no(new Error('500'))};
    });
    const inner = app as unknown as {
      _fetchLargeTag(meta: TagAnalyticsMeta): Promise<void>;
      _present(meta: TagAnalyticsMeta): void;
    };
    const run = vi
      .spyOn(inner, '_fetchLargeTag')
      .mockImplementation(async meta => {
        app.injectAnalyticsButton(null, 40, 'Fetching…');
        await done;
        inner._present({...saved(), ...meta, newPostCount: 7});
      });
    vi.spyOn(app.dataService, 'fetchInitialStats').mockResolvedValue({
      totalCount: 5010,
      meta: {name: 't', category: 4, post_count: 5010},
      initialPosts: null,
    } as never);
    return {
      run,
      finish: () => settle.ok(),
      fail: () => settle.no(),
    };
  }
  const update = () =>
    document.getElementById('tag-analytics-update-btn') as HTMLButtonElement;

  it('analyzes a fresh report again on 🔄, and shows it when it is done', async () => {
    const {app, trend, note, answer} = open();
    await app._fetchAndRender();
    answer(12);
    await vi.waitFor(() => expect(note()).toBe(''));
    const {run, finish} = analyze(app);

    update().click();
    update().click();
    await vi.waitFor(() => expect(note()).toBe('Updating… 40%'));
    expect(run).toHaveBeenCalledOnce();
    expect(update().disabled).toBe(true);
    expect(trend()).toBe('+12 (24h)');

    finish();
    await vi.waitFor(() => expect(trend()).toBe('+7 (24h)'));
    await vi.waitFor(() => expect(update().disabled).toBe(false));
    expect(note()).toBe('');
  });

  it('keeps the report on screen when 🔄 fails', async () => {
    const {app, trend, note} = open();
    await app._fetchAndRender();
    const {fail} = analyze(app);
    update().click();
    await vi.waitFor(() => expect(note()).toBe('Updating… 40%'));

    fail();
    await vi.waitFor(() => expect(note()).toBe('Could not update. Try again.'));
    expect(trend()).toBe('+3 (24h)');
    expect(update().disabled).toBe(false);
  });

  it('does not open a dashboard closed during 🔄', async () => {
    const {app, trend, note} = open();
    await app._fetchAndRender();
    const {finish} = analyze(app);
    update().click();
    await vi.waitFor(() => expect(note()).toBe('Updating… 40%'));
    app.toggleModal(false);

    finish();
    await vi.waitFor(() => expect(app.isFetching).toBe(false));
    expect(app.modal!.isOpen()).toBe(false);
    document.getElementById('tag-analytics-btn')!.click();
    expect(trend()).toBe('+7 (24h)');
  });

  it('drops the refresh of a report that was reset meanwhile', async () => {
    const {app, save, trend, answer} = open();
    vi.spyOn(app.dataService, 'resetTagCache').mockResolvedValue();
    vi.stubGlobal('confirm', () => true);
    await app._fetchAndRender();
    document.getElementById('tag-analytics-reset-btn')!.click();
    await Promise.resolve();

    answer(12);
    await new Promise(r => setTimeout(r, 5));

    expect(trend()).toBe('+3 (24h)');
    expect(save).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

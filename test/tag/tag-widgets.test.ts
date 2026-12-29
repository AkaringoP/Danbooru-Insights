// @vitest-environment jsdom
/**
 * The tag dashboard's row after User Rankings (v10): Top Artists (estimates
 * from `/related_tag.json`, then each artist counted once and kept on the
 * report) and Popular Posts (one post: best of all, of the month, random).
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import type {Database} from '../../src/core/database';
import type {RateLimitedFetch} from '../../src/core/rate-limiter';
import {SettingsManager} from '../../src/core/settings';
import type {DanbooruPost, TagAnalyticsMeta} from '../../src/types';

vi.mock('d3', () => ({}));

import {TagAnalyticsApp} from '../../src/apps/tag-analytics-app';
import {
  TagAnalyticsDataService,
  countArtistsLocally,
  popularPostQuery,
  popularPostsSearch,
  topArtistsApprox,
} from '../../src/apps/tag-analytics-data';
import {
  mountTopArtists,
  type ArtistCounts,
} from '../../src/apps/tag-widgets/top-artists';
import {
  mountPopularPosts,
  type PopularPostsState,
} from '../../src/apps/tag-widgets/popular-posts';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const tick = () => new Promise(r => setTimeout(r, 0));

const related = (name: string, frequency: number) =>
  ({tag: {name}, frequency}) as never;

describe('topArtistsApprox', () => {
  it('ranks by frequency, leaves out tags that name no artist, keeps ten', () => {
    const tags = [
      related('banned_artist', 0.5),
      related('b', 0.2),
      related('a', 0.3),
      related('unknown_artist', 0.1),
      ...Array.from({length: 12}, (_, i) => related(`x${i}`, 0.01)),
    ];
    const out = topArtistsApprox(tags, 1000);
    expect(Object.keys(out)).toHaveLength(10);
    expect(Object.keys(out).slice(0, 3)).toEqual(['a', 'b', 'x0']);
    expect(out.a).toBe(300);
    expect(out).not.toHaveProperty('banned_artist');
    expect(out).not.toHaveProperty('unknown_artist');
  });
});

describe('countArtistsLocally', () => {
  it('counts every artist of every post, most first', () => {
    const out = countArtistsLocally([
      {tag_string_artist: 'a b'},
      {tag_string_artist: 'b'},
      {tag_string_artist: ''},
      {tag_string_artist: 'anonymous_artist'},
      {},
    ]);
    expect(Object.entries(out)).toEqual([
      ['b', 2],
      ['a', 1],
    ]);
  });
});

describe('popularPostQuery', () => {
  it('uses two counted terms in every mode', () => {
    expect(popularPostQuery('touhou', 'all', 'g')).toBe(
      'touhou order:score rating:g status:active',
    );
    expect(popularPostQuery('touhou', 'month', 'e')).toBe(
      'touhou order:score age:..1mo rating:e status:active',
    );
  });

  it('asks a random post by random:1, never by a sort of the whole tag', () => {
    // `order:random` sorts every post of the tag and times out on a large
    // one; `random:1` picks by a random md5.
    expect(popularPostQuery('touhou', 'random', 's')).toBe(
      'touhou random:1 rating:s status:active',
    );
    // The link opens the posts the random one is picked from.
    expect(popularPostsSearch('touhou', 'random', 'q')).toBe(
      'touhou rating:q status:active',
    );
    expect(popularPostsSearch('touhou', 'month', 'g')).toBe(
      popularPostQuery('touhou', 'month', 'g'),
    );
  });
});

function makeService(serve: (url: string) => unknown) {
  const rl = {
    fetch: vi.fn(async (url: string) => ({
      ok: true,
      status: 200,
      json: async () => serve(url),
    })),
  };
  const service = new TagAnalyticsDataService(
    {} as Database,
    rl as unknown as RateLimitedFetch,
    'touhou',
  );
  return {service, urls: () => rl.fetch.mock.calls.map(c => c[0] as string)};
}

describe('fetchTopArtists', () => {
  it('asks the artist category once and drops the tag itself', async () => {
    const {service, urls} = makeService(() => ({
      related_tags: [related('touhou', 1), related('zun', 0.1)],
    }));
    expect(await service.fetchTopArtists('touhou', 500)).toEqual({zun: 50});
    expect(urls()).toHaveLength(1);
    expect(urls()[0]).toContain('search[category]=1');
  });
});

describe('mountTopArtists', () => {
  const rows = (host: HTMLElement) =>
    [...host.querySelectorAll('.di-top-artist-row')].map(r =>
      [...r.children].map(c => c.textContent?.trim()).join(' '),
    );

  it('draws the estimates, then the counted list in its own order', async () => {
    const host = document.createElement('div');
    let finish!: (v: ArtistCounts) => void;
    mountTopArtists(host, {
      tagName: 'touhou',
      total: 1000,
      load: async () => ({counts: {a: 300, b: 200}, exact: false}),
      refine: () => new Promise(r => (finish = r)),
    });
    await tick();
    expect(rows(host)).toEqual(['1. a ≈300 (30.0%)', '2. b ≈200 (20.0%)']);
    expect(host.querySelector('.di-top-artists-note')?.textContent).toMatch(
      /Counting/,
    );
    const link = host.querySelector('a') as HTMLAnchorElement;
    expect(decodeURIComponent(link.href)).toContain('/posts?tags=touhou a');

    finish({counts: {a: 150, b: 210}, exact: true});
    await tick();
    expect(rows(host)).toEqual(['1. b 210 (21.0%)', '2. a 150 (15.0%)']);
    expect(host.querySelector('.di-top-artists-note')).toBeNull();
  });

  it('says so when Danbooru gave nothing, and asks no counts', async () => {
    const host = document.createElement('div');
    const refine = vi.fn();
    mountTopArtists(host, {
      tagName: 't',
      total: 10,
      load: async () => null,
      refine,
    });
    await tick();
    expect(host.textContent).toMatch(/did not return/);
    expect(refine).not.toHaveBeenCalled();
  });

  it('draws nothing after destroy', async () => {
    const host = document.createElement('div');
    const w = mountTopArtists(host, {
      tagName: 't',
      total: 10,
      load: async () => ({counts: {a: 1}, exact: true}),
      refine: vi.fn(),
    });
    w.destroy();
    await tick();
    expect(host.childElementCount).toBe(0);
  });
});

const post = (id: number): DanbooruPost =>
  ({
    id,
    created_at: '2024-01-02T03:04:05.000-05:00',
    rating: 'g',
    score: 9,
    fav_count: 4,
    tag_string_artist: 'zun',
  }) as DanbooruPost;

describe('mountPopularPosts', () => {
  function setUp(nsfwEnabled = false) {
    const host = document.createElement('div');
    document.body.append(host);
    const fetch = vi.fn(async () => post(1));
    const state: PopularPostsState = {mode: 'all', rating: 'g'};
    const w = mountPopularPosts(host, {
      tagName: 'touhou',
      state,
      nsfwEnabled,
      fetch,
    });
    const tab = (rating: string) =>
      host.querySelector(
        `button[data-rating="${rating}"]`,
      ) as HTMLButtonElement;
    const select = host.querySelector('select') as HTMLSelectElement;
    const refresh = host.querySelector(
      'button.di-tag-popular-icon',
    ) as HTMLButtonElement;
    return {host, fetch, state, w, tab, select, refresh};
  }

  it('shows the best post of all first, and another mode on a change', async () => {
    const {host, fetch, select, refresh} = setUp();
    await tick();
    expect(fetch).toHaveBeenLastCalledWith('all', 'g', false);
    expect(host.textContent).toContain('Post #1');
    // The month's best first in the menu, the best of all chosen.
    expect([...select.options].map(o => o.value)).toEqual([
      'month',
      'all',
      'random',
    ]);
    expect(select.value).toBe('all');
    expect(refresh.hidden).toBe(true);

    // The menu's words are the user dashboard's.
    expect(select.options[2].textContent).toBe('Random post');
    select.value = 'random';
    select.dispatchEvent(new Event('change'));
    expect(fetch).toHaveBeenLastCalledWith('random', 'g', false);
    expect(refresh.hidden).toBe(false);
    refresh.click();
    expect(fetch).toHaveBeenLastCalledWith('random', 'g', true);
    const more = host.querySelector(
      'a.di-tag-popular-icon',
    ) as HTMLAnchorElement;
    expect(decodeURIComponent(more.href)).toContain(
      'tags=touhou rating:g status:active',
    );
  });

  it("links the post's tags to every post of each", async () => {
    const {host} = setUp();
    await tick();
    const link = host.querySelector<HTMLAnchorElement>(
      'a.di-popular-tag--artist',
    )!;
    expect(link.textContent).toBe('zun');
    expect(link.getAttribute('href')).toBe('/posts?tags=zun');
  });

  it('names the uploader in their level, and nobody when none came', async () => {
    const {host, fetch, refresh} = setUp();
    await tick();
    expect(host.textContent).not.toContain('Uploader');
    fetch.mockResolvedValueOnce({
      ...post(2),
      uploader: {id: 7, name: '<b>maker</b>', level_string: 'Gold'},
    });
    refresh.click();
    await tick();
    const link = host.querySelector<HTMLAnchorElement>(
      'a.di-popular-uploader',
    )!;
    expect(link.parentElement!.textContent).toBe('Uploader: <b>maker</b>');
    expect(link.getAttribute('href')).toBe('/users/7');
    expect(link.classList).toContain('user-gold');
  });

  it('says a post could not be loaded, keeps the month and lets 🔄 retry', async () => {
    const host = document.createElement('div');
    const state: PopularPostsState = {mode: 'month', rating: 'g'};
    const fetch = vi
      .fn<
        (
          mode: string,
          rating: string,
          fresh: boolean,
        ) => Promise<DanbooruPost | null>
      >()
      .mockRejectedValueOnce(new Error('HTTP 500'))
      .mockResolvedValueOnce(post(9));
    mountPopularPosts(host, {
      tagName: 'touhou',
      state,
      nsfwEnabled: false,
      fetch,
    });
    await tick();
    await tick();
    const select = host.querySelector('select') as HTMLSelectElement;
    const refresh = host.querySelector(
      'button.di-tag-popular-icon',
    ) as HTMLButtonElement;
    // A failure is not a month without posts: no move to the best of all.
    expect(fetch.mock.calls.map(c => c[0])).toEqual(['month']);
    expect(select.value).toBe('month');
    expect(host.textContent).toContain('Could not load the post.');
    expect(host.textContent).not.toContain('No General posts');
    expect(refresh.hidden).toBe(false);
    expect(refresh.title).toBe('Try again');

    refresh.click();
    await tick();
    await tick();
    expect(fetch).toHaveBeenLastCalledWith('month', 'g', true);
    expect(host.textContent).toContain('Post #9');
    expect(refresh.hidden).toBe(true);
  });

  it('moves on to the best of all when the last month has none, unless picked', async () => {
    const host = document.createElement('div');
    const state: PopularPostsState = {mode: 'month', rating: 'g'};
    const fetch = vi.fn(async (mode: string) =>
      mode === 'month' ? null : post(7),
    );
    mountPopularPosts(host, {
      tagName: 'touhou',
      state,
      nsfwEnabled: false,
      fetch,
    });
    await tick();
    await tick();
    const select = host.querySelector('select') as HTMLSelectElement;
    expect(fetch.mock.calls.map(c => c[0])).toEqual(['month', 'all']);
    expect(select.value).toBe('all');
    expect(host.textContent).toContain('Post #7');

    select.value = 'month';
    select.dispatchEvent(new Event('change'));
    await tick();
    expect(select.value).toBe('month');
    expect(host.textContent).toContain('No General posts in the last month.');
  });

  it('picks a post by rating: G and S always, Q and E while NSFW is on', async () => {
    const {host, fetch, state, w, tab} = setUp();
    const shown = () =>
      [...host.querySelectorAll<HTMLButtonElement>('button[data-rating]')]
        .filter(b => !b.hidden)
        .map(b => b.textContent);
    expect(shown()).toEqual(['G', 'S']);
    expect(tab('g').getAttribute('aria-pressed')).toBe('true');

    tab('s').click();
    expect(state.rating).toBe('s');
    expect(tab('s').getAttribute('aria-pressed')).toBe('true');
    expect(tab('g').getAttribute('aria-pressed')).toBe('false');
    expect(fetch).toHaveBeenLastCalledWith('all', 's', false);
    // Sensitive stays when NSFW goes off: it is not an NSFW rating.
    w.onNsfwChange(true);
    expect(shown()).toEqual(['G', 'S', 'Q', 'E']);
    w.onNsfwChange(false);
    expect(state.rating).toBe('s');

    w.onNsfwChange(true);
    tab('e').click();
    expect(state.rating).toBe('e');
    expect(fetch).toHaveBeenLastCalledWith('all', 'e', false);
    const more = host.querySelector(
      'a.di-tag-popular-icon',
    ) as HTMLAnchorElement;
    expect(decodeURIComponent(more.href)).toContain(
      'tags=touhou order:score rating:e status:active',
    );

    w.onNsfwChange(false);
    expect(shown()).toEqual(['G', 'S']);
    expect(state.rating).toBe('g');
    expect(fetch).toHaveBeenLastCalledWith('all', 'g', false);
  });

  it('opens on G when the kept rating needs NSFW and it is off', () => {
    const host = document.createElement('div');
    const state: PopularPostsState = {mode: 'all', rating: 'q'};
    const fetch = vi.fn(async () => post(1));
    mountPopularPosts(host, {
      tagName: 'touhou',
      state,
      nsfwEnabled: false,
      fetch,
    });
    expect(state.rating).toBe('g');
    expect(fetch).toHaveBeenLastCalledWith('all', 'g', false);
  });
});

function makeApp(settings = {} as unknown as SettingsManager) {
  const app = new TagAnalyticsApp(
    {} as unknown as Database,
    settings,
    'touhou',
    {fetch: vi.fn()} as unknown as RateLimitedFetch,
  );
  const patch = vi
    .spyOn(app.dataService, 'patchCachedReport')
    .mockResolvedValue();
  return {app, patch};
}

describe('the tag dashboard row', () => {
  type Internals = {
    _mountTagWidgets(meta: TagAnalyticsMeta): void;
    _destroyTagWidgets(): void;
    _popularPost(
      mode: 'all',
      nsfw: boolean,
      fresh: boolean,
    ): Promise<DanbooruPost | null>;
  };
  const mount = (app: TagAnalyticsApp, meta: TagAnalyticsMeta) => {
    document.body.innerHTML = '<div id="di-tag-widget-row"></div>';
    (app as unknown as Internals)._destroyTagWidgets();
    (app as unknown as Internals)._mountTagWidgets(meta);
  };
  const widgets = () =>
    [...document.querySelectorAll<HTMLElement>('[data-widget]')].map(
      e => e.dataset.widget,
    );

  it('estimates and counts the artists once, whatever the redraws', async () => {
    const {app, patch} = makeApp();
    const approx = vi
      .spyOn(app.dataService, 'fetchTopArtists')
      .mockResolvedValue({a: 30});
    const exact = vi
      .spyOn(app.dataService, 'fetchExactRelatedCounts')
      .mockResolvedValue({counts: {a: 31}, complete: true});
    vi.spyOn(app.dataService, 'fetchPopularPost').mockResolvedValue(null);
    const meta = {category: 4, post_count: 100} as TagAnalyticsMeta;

    mount(app, meta);
    mount(app, meta);
    await tick();
    await tick();
    expect(widgets()).toEqual(['topArtists', 'popularPosts']);
    expect(approx).toHaveBeenCalledTimes(1);
    expect(exact).toHaveBeenCalledTimes(1);
    expect(meta.artistCounts).toEqual({a: 31});
    expect(meta.relatedCountsExact).toEqual({artist: true});
    // The estimates are saved as estimates, whatever the report held.
    expect(patch).toHaveBeenNthCalledWith(1, {
      artistCounts: {a: 30},
      relatedCountsExact: {artist: false},
    });
    expect(patch).toHaveBeenLastCalledWith({
      artistCounts: {a: 31},
      relatedCountsExact: {artist: true},
    });
  });

  it('sends nothing for a report that holds counted artists', async () => {
    const {app} = makeApp();
    const approx = vi.spyOn(app.dataService, 'fetchTopArtists');
    const exact = vi.spyOn(app.dataService, 'fetchExactRelatedCounts');
    vi.spyOn(app.dataService, 'fetchPopularPost').mockResolvedValue(null);
    mount(app, {
      category: 3,
      post_count: 100,
      artistCounts: {a: 5},
      relatedCountsExact: {artist: true},
    } as unknown as TagAnalyticsMeta);
    await tick();
    expect(document.body.textContent).toContain('a');
    expect(approx).not.toHaveBeenCalled();
    expect(exact).not.toHaveBeenCalled();
  });

  it('has no Top Artists on an artist page', () => {
    const {app} = makeApp();
    vi.spyOn(app.dataService, 'fetchPopularPost').mockResolvedValue(null);
    mount(app, {category: 1, post_count: 5} as TagAnalyticsMeta);
    expect(widgets()).toEqual(['popularPosts']);
  });

  it('opens Popular Posts on the last month', async () => {
    const {app} = makeApp();
    const fetch = vi
      .spyOn(app.dataService, 'fetchPopularPost')
      .mockResolvedValue(post(1));
    mount(app, {category: 1, post_count: 5} as TagAnalyticsMeta);
    await tick();
    expect(document.querySelector('select')?.value).toBe('month');
    expect(fetch.mock.calls.map(c => c.slice(1))).toEqual([['month', 'g']]);
  });

  it('reuses a popular post for the open, and asks again when fresh or empty', async () => {
    const {app} = makeApp();
    const fetch = vi
      .spyOn(app.dataService, 'fetchPopularPost')
      .mockResolvedValueOnce(post(1))
      .mockResolvedValueOnce(post(2))
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(post(3));
    const get = (fresh = false) =>
      (app as unknown as Internals)._popularPost('all', false, fresh);
    expect((await get())?.id).toBe(1);
    expect((await get())?.id).toBe(1);
    expect((await get(true))?.id).toBe(2);
    expect(await get(true)).toBeNull();
    await tick();
    expect((await get())?.id).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('does not keep a popular post that could not be asked', async () => {
    const {app} = makeApp();
    const fetch = vi
      .spyOn(app.dataService, 'fetchPopularPost')
      .mockRejectedValueOnce(new Error('HTTP 500'))
      .mockResolvedValueOnce(post(4));
    const get = () =>
      (app as unknown as Internals)._popularPost('all', false, false);
    await expect(get()).rejects.toThrow('HTTP 500');
    await tick();
    expect((await get())?.id).toBe(4);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});

describe('the ⚙ of the tag dashboard', () => {
  it('opens the settings, closes them, and opens them again', () => {
    const {app} = makeApp(new SettingsManager());
    const gear = document.createElement('button');
    document.body.replaceChildren(gear);
    gear.onclick = () => app.showSettingsPopover(gear);
    const open = () =>
      document.querySelectorAll('#tag-analytics-settings-popover').length;
    gear.click();
    expect(open()).toBe(1);
    gear.click();
    expect(open()).toBe(0);
    gear.click();
    expect(open()).toBe(1);
    // Closed another way, the next press opens them.
    document.querySelector<HTMLElement>('#popover-cancel-btn')!.click();
    expect(open()).toBe(0);
    gear.click();
    expect(open()).toBe(1);

    // Escape closes them and not the dashboard, which listens too.
    const dashboard = vi.fn();
    document.addEventListener('keydown', dashboard);
    const escape = () =>
      gear.dispatchEvent(
        new KeyboardEvent('keydown', {key: 'Escape', bubbles: true}),
      );
    escape();
    expect(open()).toBe(0);
    expect(document.activeElement).toBe(gear);
    expect(dashboard).not.toHaveBeenCalled();
    escape();
    expect(dashboard).toHaveBeenCalledTimes(1);
    document.removeEventListener('keydown', dashboard);
  });
});

describe('fetchPopularPost', () => {
  const failing = (response: unknown) =>
    new TagAnalyticsDataService(
      {} as Database,
      {fetch: vi.fn(async () => response)} as unknown as RateLimitedFetch,
      'touhou',
    );

  it('gives the first post, or null for a tag without one', async () => {
    const some = makeService(() => [post(5)]);
    expect(
      (await some.service.fetchPopularPost('touhou', 'all', 'g'))?.id,
    ).toBe(5);
    expect(some.urls()[0]).toContain(
      encodeURIComponent('touhou order:score rating:g status:active'),
    );
    // The uploader's name comes with the post, not by a second request.
    expect(some.urls()).toHaveLength(1);
    expect(some.urls()[0]).toContain('uploader[id,name,level_string]');
    const none = makeService(() => []);
    expect(
      await none.service.fetchPopularPost('touhou', 'all', 'g'),
    ).toBeNull();
  });

  it('throws on an HTTP error or a reply that is not a list', async () => {
    // Danbooru's timeout is a 500 with a JSON error body.
    const timedOut = failing({
      ok: false,
      status: 500,
      json: async () => ({success: false, error: 'QueryCanceled'}),
    });
    await expect(
      timedOut.fetchPopularPost('touhou', 'random', 'g'),
    ).rejects.toThrow('HTTP 500');
    const odd = failing({ok: true, status: 200, json: async () => ({})});
    await expect(odd.fetchPopularPost('touhou', 'all', 'g')).rejects.toThrow();
  });
});

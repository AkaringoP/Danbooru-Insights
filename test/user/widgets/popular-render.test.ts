/**
 * @vitest-environment jsdom
 */
import {beforeEach, describe, expect, it, vi} from 'vitest';
import type {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import type {PostsByRating} from '../../../src/core/analytics/types';
import {renderTopPostsWidget} from '../../../src/apps/user-widgets/popular-render';
import type {DanbooruPost, TargetUser} from '../../../src/types';

const post = (id: number, rating: string) =>
  ({
    id,
    rating,
    score: id,
    fav_count: 1,
    created_at: '2026-12-20T00:00:00Z',
    preview_file_url: `https://cdn.donmai.us/${id}.jpg`,
  }) as unknown as DanbooruPost;

const byRating = (base: number, only = 'gsqe'): PostsByRating => ({
  g: only.includes('g') ? post(base + 1, 'g') : null,
  s: only.includes('s') ? post(base + 2, 's') : null,
  q: only.includes('q') ? post(base + 3, 'q') : null,
  e: only.includes('e') ? post(base + 4, 'e') : null,
});

const user = {name: 'some one', normalizedName: 'some_one'} as TargetUser;

function setUp(
  options: {
    nsfw?: boolean;
    recent?: PostsByRating | null;
    random?: Partial<PostsByRating> | null;
    again?: Partial<PostsByRating>;
  } = {},
) {
  const host = document.createElement('div');
  document.body.append(host);
  const getRandomPosts = vi.fn(async () => options.again ?? {});
  const widget = renderTopPostsWidget(
    host,
    byRating(100),
    options.recent === undefined ? byRating(200) : options.recent,
    options.random === undefined ? byRating(300) : options.random,
    options.nsfw ?? false,
    {getRandomPosts} as unknown as AnalyticsDataManager,
    {targetUser: user},
  );
  const tab = (rating: string) =>
    host.querySelector<HTMLElement>(`button[data-mode="${rating}"]`)!;
  const tabs = () =>
    [...host.querySelectorAll<HTMLElement>('button.top-post-tab')]
      .filter(b => b.style.display !== 'none')
      .map(b => b.textContent);
  const choose = (mode: string) => {
    const select = host.querySelector('select')!;
    select.value = mode;
    select.dispatchEvent(new Event('change'));
  };
  const text = () => host.querySelector('.top-post-content')!.textContent!;
  const refresh = host.querySelector<HTMLElement>('#analytics-random-refresh')!;
  return {host, widget, tab, tabs, choose, text, refresh, getRandomPosts};
}

describe('renderTopPostsWidget', () => {
  beforeEach(() => {
    document.body.replaceChildren();
  });

  it('shows every choice by rating: G and S, and Q and E with NSFW on', () => {
    const {tab, tabs, choose, text, widget} = setUp();
    // The week's best first, General.
    expect(tabs()).toEqual(['G', 'S']);
    expect(tab('g').getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('Post #201');

    // One rating for all three choices.
    tab('s').click();
    expect(text()).toContain('Post #202');
    expect(text()).toContain('Sensitive');
    choose('most');
    expect(tabs()).toEqual(['G', 'S']);
    expect(text()).toContain('Post #102');
    choose('random');
    expect(text()).toContain('Post #302');

    widget.onNsfwChange(true);
    expect(tabs()).toEqual(['G', 'S', 'Q', 'E']);
    tab('e').click();
    expect(text()).toContain('Post #304');
    choose('recent');
    expect(text()).toContain('Post #204');

    // NSFW off: an NSFW rating gives way to General, Sensitive would stay.
    widget.onNsfwChange(false);
    expect(tabs()).toEqual(['G', 'S']);
    expect(tab('g').getAttribute('aria-pressed')).toBe('true');
    expect(text()).toContain('Post #201');
  });

  it('opens with Q and E when NSFW is on', () => {
    expect(setUp({nsfw: true}).tabs()).toEqual(['G', 'S', 'Q', 'E']);
  });

  it('says which rating has no upload, and searches the week by rating', () => {
    const opened: string[] = [];
    vi.spyOn(window, 'open').mockImplementation(url => {
      opened.push(decodeURIComponent(String(url)));
      return null;
    });
    const {host, tab, choose, text} = setUp({
      recent: byRating(200, 'g'),
      random: byRating(300, 'g'),
    });
    const more = host.querySelector<HTMLElement>('#analytics-more-post-link')!;
    more.click();
    expect(opened.pop()).toBe(
      '/posts?tags=user:some_one order:score age:<1w rating:g',
    );
    tab('s').click();
    expect(text()).toBe('No Sensitive uploads in the last 7 days.');
    expect(more.style.display).toBe('none');
    choose('random');
    expect(text()).toBe('No Sensitive uploads.');
    vi.restoreAllMocks();
  });

  it('shows 0 favorites as 0, not as unknown', () => {
    const {text} = setUp({
      recent: {...byRating(200), g: {...post(201, 'g'), fav_count: 0}},
    });
    expect(text()).toContain('Favs: 0');
  });

  it('🔄 asks for another random post of the rating shown only', async () => {
    const {tab, choose, text, refresh, getRandomPosts} = setUp({
      again: {s: post(999, 's')},
    });
    choose('random');
    tab('s').click();
    refresh.click();
    await vi.waitFor(() => expect(text()).toContain('Post #999'));
    expect(getRandomPosts).toHaveBeenCalledTimes(1);
    expect(getRandomPosts).toHaveBeenCalledWith(user, ['s']);
    // The other ratings keep the post they had.
    tab('g').click();
    expect(text()).toContain('Post #301');
  });

  it('tells a post that could not be had from a rating without one', async () => {
    const {tab, choose, text, refresh, getRandomPosts} = setUp({
      random: {g: post(301, 'g'), s: null, q: null, e: null, failed: true},
      again: {s: null},
    });
    choose('random');
    tab('s').click();
    expect(text()).toBe('Could not load a post. 🔄 tries again.');
    refresh.click();
    await vi.waitFor(() => expect(text()).toBe('No Sensitive uploads.'));
    expect(getRandomPosts).toHaveBeenCalledWith(user, ['s']);
  });

  it("offers to ask again when the week's or the best posts failed", async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const getRecentPopularPosts = vi.fn(async () => byRating(500));
    const getTopPostsByType = vi.fn(async () => {
      throw new Error('HTTP 500');
    });
    renderTopPostsWidget(
      host,
      null,
      {...byRating(200, 's'), failed: true},
      byRating(300),
      false,
      {
        getRecentPopularPosts,
        getTopPostsByType,
      } as unknown as AnalyticsDataManager,
      {targetUser: user},
    );
    const text = () => host.querySelector('.top-post-content')!.textContent!;
    const again = () =>
      host.querySelector<HTMLElement>('.di-load-failed-retry')!;
    // General did not come; the request failed, so it is not "none".
    expect(text()).toContain('Could not load the post.');
    again().click();
    expect(text()).toBe('Loading…');
    await vi.waitFor(() => expect(text()).toContain('Post #501'));
    expect(getRecentPopularPosts).toHaveBeenCalledWith(user, true);

    // A second failure keeps the button.
    const select = host.querySelector('select')!;
    select.value = 'most';
    select.dispatchEvent(new Event('change'));
    again().click();
    await vi.waitFor(() => expect(getTopPostsByType).toHaveBeenCalled());
    await vi.waitFor(() => expect(again()).not.toBeNull());
    expect(text()).toContain('Could not load the post.');
  });

  it('fades in the post the viewer chose, not the first one drawn', () => {
    const animate = vi.fn();
    const original = Element.prototype.animate;
    Element.prototype.animate = animate as never;
    try {
      const {tab, choose} = setUp();
      expect(animate).not.toHaveBeenCalled();
      tab('s').click();
      expect(animate).toHaveBeenCalledTimes(1);
      choose('most');
      expect(animate).toHaveBeenCalledTimes(2);
    } finally {
      Element.prototype.animate = original;
    }
  });

  it('links each tag to every post of the tag, in its category', () => {
    const tagged = {
      ...post(201, 'g'),
      tag_string_artist: 'some_artist',
      tag_string_copyright: 'some_game',
      tag_string_character: 'ann_(some_game) bea c d e f',
    };
    const {host} = setUp({recent: {...byRating(200), g: tagged}});

    const links = [
      ...host.querySelectorAll<HTMLAnchorElement>('a.di-popular-tag'),
    ];
    expect(links[0].getAttribute('href')).toBe('/posts?tags=some_artist');
    expect(links[0].className).toContain('--artist');
    expect(links[1].className).toContain('--copyright');
    expect(links[2].className).toContain('--character');
    expect(links[2].getAttribute('href')).toBe('/posts?tags=ann_(some_game)');
    expect(links[2].target).toBe('_blank');
    expect(
      [...host.querySelectorAll('.di-popular-tags > div')].map(
        line => line.textContent,
      ),
    ).toEqual([
      'Artist: some_artist',
      'Copyright: some_game',
      'Character: ann_(some_game), bea, c, d, e…',
    ]);
  });

  it('waits for the random posts without holding the card back', async () => {
    let arrive!: (posts: PostsByRating | null) => void;
    const host = document.createElement('div');
    document.body.append(host);
    renderTopPostsWidget(
      host,
      byRating(100),
      byRating(200),
      new Promise<PostsByRating | null>(resolve => (arrive = resolve)),
      false,
      {} as AnalyticsDataManager,
      {targetUser: user},
    );
    const text = () => host.querySelector('.top-post-content')!.textContent!;
    expect(text()).toContain('Post #201');
    const select = host.querySelector('select')!;
    select.value = 'random';
    select.dispatchEvent(new Event('change'));
    expect(text()).toBe('Loading…');
    arrive(byRating(300));
    await vi.waitFor(() => expect(text()).toContain('Post #301'));
  });
});

// @vitest-environment jsdom
/**
 * How many posts a user has, when Danbooru's count of the search is behind:
 * it is kept for five minutes, while the profile's counter has an upload at
 * once. On a real IndexedDB (fake-indexeddb), with the syncs run as they are.
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {Database} from '../../../src/core/database';
import {patchSyncMeta, readSyncMeta} from '../../../src/core/sync-meta';
import type {RateLimitedFetch} from '../../../src/core/rate-limiter';
import type {DanbooruPost, TargetUser} from '../../../src/types';

const UID = 42;
const USER = {
  id: '42',
  name: 'some user',
  joinDate: new Date('2020-01-01T00:00:00Z'),
} as TargetUser;

/** What Danbooru answers: the search's count, the counter, the posts. */
let counted: number | null;
let counter: number | null;
let posts: DanbooruPost[];
let asked: string[];
let db: Database;

function upload(id: number): DanbooruPost {
  return {
    id,
    uploader_id: UID,
    created_at: '2026-12-01T12:00:00.000-05:00',
    updated_at: '2026-12-01T12:00:00.000-05:00',
    up_score: 1,
    down_score: 0,
    rating: 'g',
    tag_count: 30,
    tag_count_general: 20,
    tag_string_character: '',
    tag_string_copyright: '',
    tag_string_general: 'solo',
    tag_string_meta: '',
    tag_string_artist: '',
    source: '',
  } as unknown as DanbooruPost;
}

const uploads = (n: number) =>
  Array.from({length: n}, (_, i) => upload(101 + i));

function answer(url: string): {status: number; body: unknown} {
  const params = new URL(url, 'https://danbooru.donmai.us').searchParams;
  const tags = params.get('tags') ?? '';
  if (url.startsWith('/users/')) {
    return counter === null
      ? {status: 500, body: {}}
      : {status: 200, body: {post_upload_count: counter}};
  }
  if (url.startsWith('/counts/posts.json')) {
    // The count of the posts below the first one found (T-508).
    if (tags.includes('id:<')) return {status: 200, body: {counts: {posts: 0}}};
    return counted === null
      ? {status: 500, body: {}}
      : {status: 200, body: {counts: {posts: counted}}};
  }
  if (!url.startsWith('/posts.json')) return {status: 200, body: []};
  if (tags.includes('date:>=')) return {status: 200, body: posts.slice(0, 1)};
  const cursor = /^a(\d+)$/.exec(params.get('page') ?? '');
  const after = cursor ?? /id:>(\d+)/.exec(tags);
  const page = cursor ? 1 : Number(params.get('page') ?? 1);
  const limit = Number(params.get('limit') ?? 200);
  const rest = posts.filter(p => p.id > Number(after?.[1] ?? 0));
  return {status: 200, body: rest.slice((page - 1) * limit, page * limit)};
}

const limiter = {
  fetch: async (url: string) => {
    asked.push(decodeURIComponent(url).replace(/\+/g, ' '));
    const {status, body} = answer(url);
    return {
      ok: status === 200,
      status,
      headers: new Headers(),
      json: async () => body,
    };
  },
  backoffRemainingMs: () => 0,
  trafficSummary: () => ({
    edge429s: 0,
    peakOk: {sent1s: 0, sent10s: 0, sent60s: 0, sent120s: 0},
  }),
} as unknown as RateLimitedFetch;

/** What a page newly loaded has, but for the database. */
function manager(): AnalyticsDataManager {
  const adm = new AnalyticsDataManager(db, limiter);
  vi.spyOn(adm, 'refreshCriticalStats').mockResolvedValue();
  return adm;
}

const total = () => manager().getTotalPostCount(USER);

/** The profile page's statistics, as Grass wraps them. */
function drawProfile(rows: Array<[string, string]>): void {
  document.body.innerHTML = `<div id="danbooru-grass-wrapper"><div><table>
    <tbody>${rows
      .map(([label, value]) => `<tr><th>${label}</th><td>${value}</td></tr>`)
      .join('')}</tbody></table></div></div>`;
}

beforeEach(() => {
  db = new Database();
  posts = uploads(3);
  counted = 3;
  counter = 3;
  asked = [];
  localStorage.clear();
  document.body.innerHTML = '';
});

afterEach(async () => {
  db.close();
  await Dexie.delete('DanbooruGrassDB');
  vi.restoreAllMocks();
});

describe('the total while the count of the search is behind', () => {
  it("is the profile's counter, which has the new uploads at once", async () => {
    counted = 48370;
    counter = 48374;

    expect(await total()).toBe(48374);
    expect(asked).toEqual([
      '/counts/posts.json?tags=user:some_user',
      '/users/42.json?only=post_upload_count',
    ]);
  });

  it('is the count when the counter is the one behind', async () => {
    counted = 100;
    counter = 97;

    expect(await total()).toBe(100);
  });

  it('is the counter alone when the count cannot be had', async () => {
    counted = null;
    counter = 48374;

    expect(await total()).toBe(48374);
  });

  it('is the count alone when no counter can be had', async () => {
    counted = 48370;
    counter = null;

    expect(await total()).toBe(48370);
  });

  it("is read from the page's Posts row when the counter is not answered", async () => {
    counted = 48370;
    counter = null;
    // Another user's profile: no Email row, so "Posts" is the fifth row and
    // "Deleted Posts" the sixth.
    drawProfile([
      ['User ID', '42'],
      ['Join Date', '2020-01-01'],
      ['Level', 'Member'],
      ['Post Limit', '<a href="#">none</a>'],
      ['Posts', '<a href="#">48374</a> (<a href="#">view edits by others</a>)'],
      ['Deleted Posts', '<a href="#">99</a>'],
    ]);

    expect(await total()).toBe(48374);
  });
});

describe('a sync started while the count is behind', () => {
  it('ends a quick sync on the number of posts, not on the count', async () => {
    counted = 2;
    const progress = vi.fn();

    await manager().quickSyncAllPosts(USER, progress);

    expect(progress.mock.calls[0].slice(0, 2)).toEqual([0, 3]);
    expect(progress.mock.calls.at(-1)).toEqual([3, 3, 'PREPARING']);
    expect(await db.posts.where('uploader_id').equals(UID).count()).toBe(3);
  });

  it('ends a full sync on the number of posts, not on the count', async () => {
    counted = 2;
    const progress = vi.fn();

    const outcome = await manager().syncAllPosts(USER, progress);

    expect(outcome.complete).toBe(true);
    expect(progress.mock.calls.at(-1)).toEqual([3, 3, 'PREPARING']);
  });
});

describe('a counter that runs ahead of the posts', () => {
  it('asks for one sync, then is read less what it was ahead by', async () => {
    // Seven more than the account has: the counter's own error.
    counter = 10;
    expect(await total()).toBe(10);

    await manager().quickSyncAllPosts(USER, vi.fn());

    expect((await readSyncMeta(db, UID))?.profileCountOver).toBe(7);
    expect(await total()).toBe(3);

    // An upload: the counter has it, the count not yet.
    posts = uploads(4);
    counter = 11;
    expect(await total()).toBe(4);
  });

  it('is learnt by a full sync too, and forgotten once it agrees', async () => {
    counter = 10;
    await manager().syncAllPosts(USER, vi.fn());
    expect((await readSyncMeta(db, UID))?.profileCountOver).toBe(7);

    // Danbooru recounted the account's counters.
    counter = 3;
    await manager().syncAllPosts(USER, vi.fn());

    expect((await readSyncMeta(db, UID))?.profileCountOver).toBeUndefined();
    expect(await total()).toBe(3);
  });

  it('is not learnt from a counter that cannot be asked', async () => {
    counter = null;

    await manager().quickSyncAllPosts(USER, vi.fn());

    expect((await readSyncMeta(db, UID))?.profileCountOver).toBeUndefined();
  });

  it('does not take an upload made as the sync ends for its error', async () => {
    counted = 3;
    const adm = manager();
    // Two uploads after the last page is read, before the counter is.
    const rowsIn = adm.recordFullSyncMeta.bind(adm);
    vi.spyOn(adm, 'recordFullSyncMeta').mockImplementation(async (...args) => {
      posts = uploads(5);
      counter = 5;
      await rowsIn(...args);
    });

    await adm.quickSyncAllPosts(USER, vi.fn());

    expect(await db.posts.where('uploader_id').equals(UID).count()).toBe(3);
    expect((await readSyncMeta(db, UID))?.profileCountOver).toBeUndefined();
    // The count of the search is still the old one.
    expect(await adm.getTotalPostCount(USER)).toBe(5);
    expect(await total()).toBe(5);
  });

  it('is told from the uploads made as the sync ends', async () => {
    const adm = manager();
    await adm.quickSyncAllPosts(USER, vi.fn());
    posts = uploads(5);
    counter = 12;

    await adm.noteProfileCount(USER, UID);

    expect((await readSyncMeta(db, UID))?.profileCountOver).toBe(7);
    expect(await total()).toBe(5);
  });

  it('is not learnt when the new uploads cannot be told', async () => {
    const adm = manager();
    await adm.quickSyncAllPosts(USER, vi.fn());
    counter = 5;
    vi.spyOn(limiter, 'fetch').mockImplementation(async url => {
      const isList = String(url).startsWith('/posts.json');
      return {
        ok: !isList,
        status: isList ? 500 : 200,
        headers: new Headers(),
        json: async () => answer(String(url)).body,
      } as unknown as Response;
    });

    await adm.noteProfileCount(USER, UID);

    expect((await readSyncMeta(db, UID))?.profileCountOver).toBeUndefined();
  });

  it('is kept no larger than the count of the search leaves it', async () => {
    await manager().quickSyncAllPosts(USER, vi.fn());
    // Two uploads an earlier version took for the counter's error.
    await patchSyncMeta(db, UID, {profileCountOver: 2});
    posts = uploads(5);
    counter = 5;
    expect(await total()).toBe(3);

    // Five minutes later the count has them.
    counted = 5;
    expect(await total()).toBe(5);
    expect((await readSyncMeta(db, UID))?.profileCountOver).toBeUndefined();

    // The next upload shows at once.
    counter = 6;
    expect(await total()).toBe(6);
  });

  it('forgets the total it had, so the next reading is the new one', async () => {
    counter = 10;
    const adm = manager();
    expect(await adm.getTotalPostCount(USER)).toBe(10);

    await adm.quickSyncAllPosts(USER, vi.fn());

    expect(await adm.getTotalPostCount(USER)).toBe(3);
  });
});

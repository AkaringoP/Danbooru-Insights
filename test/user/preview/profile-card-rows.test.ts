// @vitest-environment jsdom
/**
 * The profile card and Signature Characters give the same numbers, whichever
 * was opened first, on a real IndexedDB (fake-indexeddb): the card is made
 * again when the rows have changed, and counts the uploads the rows lack.
 */
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {AnalyticsDataManager} from '../../../src/core/analytics-data-manager';
import {Database} from '../../../src/core/database';
import {POST_FIELDS_VERSION, toPostRecord} from '../../../src/core/post-record';
import {patchSyncMeta} from '../../../src/core/sync-meta';
import {resetTopLevelSessionCache} from '../../../src/core/top-level-tags';
import type {RateLimitedFetch} from '../../../src/core/rate-limiter';
import type {DanbooruPost, TargetUser} from '../../../src/types';

const UID = 42;
const USER = {id: '42', name: 'some user'} as TargetUser;
const SIZES: Record<string, number> = {ryoshu: 4650, araya: 681};
const always = () => true;

/** The user's uploads on Danbooru: 434 of Ryoshu alone, then of Araya. */
let danbooru: DanbooruPost[];
let asked: string[];
/** Makes the lookup of new uploads fail. */
let refuseNew: boolean;
let db: Database;

function upload(id: number, character: string): DanbooruPost {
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
    tag_string_character: character,
    tag_string_copyright: 'limbus_company',
    tag_string_general: 'solo',
    tag_string_meta: '',
    tag_string_artist: '',
    source: '',
  } as unknown as DanbooruPost;
}

function answer(url: string): unknown {
  const params = new URL(url, 'https://danbooru.donmai.us').searchParams;
  if (url.startsWith('/tags.json')) {
    const names = (params.get('search[name_comma]') ?? '').split(',');
    return names.map(name => ({name, post_count: SIZES[name] ?? 0}));
  }
  const after = /^user:some_user order:id id:>(\d+)$/.exec(
    params.get('tags') ?? '',
  );
  if (!after) return [];
  if (refuseNew) throw new Error('offline');
  return danbooru
    .filter(p => p.id > Number(after[1]))
    .slice(0, Number(params.get('limit')));
}

const limiter = {
  fetch: async (url: string) => {
    asked.push(decodeURIComponent(url).replace(/\+/g, ' '));
    const body = answer(url);
    return {
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => body,
    };
  },
  backoffRemainingMs: () => 0,
} as unknown as RateLimitedFetch;

/** Stores all that Danbooru has, as a sync leaves it. */
async function sync(): Promise<void> {
  await db.posts.bulkPut(danbooru.map((p, i) => toPostRecord(p, i + 1)));
  await patchSyncMeta(db, UID, {
    fieldsVersion: POST_FIELDS_VERSION,
    changeWatermark: danbooru.length,
  });
  localStorage.setItem(
    `danbooru_grass_last_sync_${UID}`,
    `sync of ${danbooru.length}`,
  );
  new AnalyticsDataManager(db, limiter).forgetLocalRows(UID);
}

const upTo = (ryoshu: number, araya: number) => [
  ...Array.from({length: ryoshu}, (_, i) => upload(1 + i, 'ryoshu')),
  ...Array.from({length: araya}, (_, i) => upload(1001 + i, 'araya')),
];

/** What a page newly loaded has, but for the database. */
const manager = () => new AnalyticsDataManager(db, limiter);

const cardOf = (syncsFirst?: () => boolean) =>
  manager().getProfileCard(USER, danbooru.length, syncsFirst);

/** Signature Characters' lead, as the dashboard opened now has it. */
async function dashboardLead() {
  const data = await manager().getSignatureTags(USER);
  const {name, uploads, posts} = data!.kinds.character!.signature[0];
  return {character: name, signature: {uploads, posts}};
}

beforeEach(async () => {
  localStorage.clear();
  document.body.dataset.currentUserLevel = '20';
  resetTopLevelSessionCache();
  asked = [];
  refuseNew = false;
  db = new Database();
  await db.open();
  danbooru = upTo(434, 120);
  await sync();
});

afterEach(async () => {
  db.close();
  await Dexie.delete('DanbooruGrassDB');
  vi.restoreAllMocks();
});

describe('a card kept from before the rows changed', () => {
  it('is made again after a sync, as the dashboard counts', async () => {
    expect(await cardOf()).toMatchObject({
      character: 'ryoshu',
      signature: {uploads: 434, posts: 4650},
    });

    danbooru = upTo(434, 228);
    await sync();

    const lead = await dashboardLead();
    expect(lead).toMatchObject({
      character: 'araya',
      signature: {uploads: 228, posts: 681},
    });
    expect(await cardOf()).toMatchObject(lead);
  });

  it('is made again when changed posts were stored', async () => {
    await cardOf();
    // A catch-up: the same posts, some of them tagged anew.
    danbooru = danbooru.map(p =>
      p.id <= 150 ? upload(p.id, 'ryoshu araya') : p,
    );
    await db.posts.bulkPut(danbooru.map((p, i) => toPostRecord(p, i + 1)));
    await patchSyncMeta(db, UID, {changeWatermark: 9999});
    manager().forgetLocalRows(UID);

    const lead = await dashboardLead();
    expect(lead.character).toBe('araya');
    expect(await cardOf()).toMatchObject(lead);
  });

  it('is used again while nothing has changed', async () => {
    const first = await cardOf();
    asked = [];
    expect(await cardOf()).toEqual({
      ...first,
      madeFrom: expect.any(String),
    });
    expect(asked).toEqual([]);
  });
});

describe('a card opened while the rows are behind', () => {
  const newUploads = () => asked.filter(url => url.includes('order:id id:>'));

  it('counts the uploads since, as the dashboard does once synced', async () => {
    await cardOf(always);
    danbooru = upTo(434, 228);
    asked = [];

    const card = await cardOf(always);

    expect(card).toMatchObject({
      character: 'araya',
      signature: {uploads: 228, posts: 681},
      base: 662,
    });
    expect(newUploads()).toHaveLength(1);
    // Nothing is stored: that is the sync's.
    expect(await db.posts.count()).toBe(554);
    await sync();
    expect(await dashboardLead()).toMatchObject({
      character: card.character,
      signature: {uploads: 228, posts: 681},
    });
  });

  it('reads more than a page of them', async () => {
    danbooru = upTo(434, 120 + 450);
    const card = await cardOf(always);
    expect(card.base).toBe(1004);
    expect(newUploads()).toHaveLength(3);
  });

  it('keeps to the rows when the dashboard would open with them', async () => {
    danbooru = upTo(434, 123);
    const card = await cardOf(() => false);
    expect(card).toMatchObject({character: 'ryoshu', base: 554});
    expect(newUploads()).toEqual([]);
  });

  it('keeps to the rows when it is too far behind', async () => {
    danbooru = upTo(434, 120 + 1001);
    expect((await cardOf(always)).base).toBe(554);
    expect(newUploads()).toEqual([]);
  });

  it('shows the rows, and asks again, when they cannot be had', async () => {
    danbooru = upTo(434, 228);
    refuseNew = true;
    expect(await cardOf(always)).toMatchObject({
      character: 'ryoshu',
      base: 554,
    });
    refuseNew = false;
    expect((await cardOf(always)).character).toBe('araya');
  });
});

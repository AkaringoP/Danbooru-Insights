// @vitest-environment jsdom
/**
 * The profile card's pure core (v10 stage 4): the picture candidates, the
 * monthly line, and which requests each kind of viewer sends.
 */
import {
  copyrightsOfCharacter,
  createSignatureScan,
  pickSignaturePictures,
} from '../../../src/core/signature-tags';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {
  CANDIDATES_KEPT,
  createBackgroundPicker,
  loadProfileCard,
  monthsFromDays,
  wholeMonths,
  type CardLocal,
  type ProfileCardOptions,
  type ProfileCardRequests,
} from '../../../src/core/profile-card';
import {createLocalDistributionCounter} from '../../../src/core/local-distributions';
import type {PostRecord} from '../../../src/types';

const NOW = new Date('2026-12-21T12:00:00Z');

function row(over: Partial<PostRecord> & {id: number}): PostRecord {
  return {
    uploader_id: 1,
    no: over.id,
    created_at: '2026-01-05T10:00:00.000-05:00',
    score: 0,
    rating: 'g',
    tag_count_general: 20,
    chr: '',
    cpy: '',
    ...over,
  };
}

/** The tags that imply the character of these tests. */
const FORMS = ['doodle_sensei_(ba)'];

function localOf(rows: PostRecord[]): CardLocal {
  const counter = createLocalDistributionCounter();
  const picker = createBackgroundPicker();
  const signature = createSignatureScan();
  for (const r of rows) {
    signature.add(r);
    counter.add(r);
    picker.add(r);
  }
  return {
    local: counter.result(),
    days: rows.map(r => r.created_at.slice(0, 10)),
    best: picker.result(),
    copyrightsOf: character =>
      copyrightsOfCharacter(signature.result(), character),
    picturesOf: async character =>
      pickSignaturePictures(
        signature.result(),
        'character',
        character,
        new Set(FORMS),
        {live: true},
      ),
  };
}

/** Requests answered by `answer(url)`; every URL asked is recorded. */
function fakeRequests(answer: (url: string) => unknown): ProfileCardRequests & {
  urls: string[];
  counted: string[];
} {
  const urls: string[] = [];
  const counted: string[] = [];
  return {
    urls,
    counted,
    fetchJson: async url => {
      urls.push(decodeURIComponent(url).replace(/\+/g, ' '));
      const body = answer(decodeURIComponent(url).replace(/\+/g, ' '));
      if (body instanceof Error) throw body;
      return body;
    },
    count: async tags => {
      counted.push(tags);
      return 25;
    },
    topLevel: async names => new Map(names.map(n => [n, true])),
    formsOf: async () => new Set(FORMS),
  };
}

function options(over: Partial<ProfileCardOptions>): ProfileCardOptions {
  return {
    local: null,
    known: {character: null, copyright: null},
    anonymous: false,
    to: '2026-12-22',
    now: NOW,
    zone: 'UTC',
    ...over,
  };
}

const imageOf = (id: number) => ({
  id,
  preview_file_url: `https://cdn.donmai.us/180x180/${id}.jpg`,
  media_asset: {
    variants: [
      {
        type: '720x720',
        url: `https://cdn.donmai.us/720x720/${id}.webp`,
        width: 720,
        height: 720,
        file_ext: 'webp',
      },
    ],
  },
});

afterEach(() => {
  document.body.removeAttribute('data-current-user-level');
});

describe('createBackgroundPicker', () => {
  it('keeps rating:g active uploads only, best scores first', () => {
    const picker = createBackgroundPicker();
    picker.add(row({id: 1, score: 50, chr: 'a'}));
    picker.add(row({id: 2, score: 90, chr: 'a', rating: 's'}));
    picker.add(row({id: 3, score: 80, chr: 'a', is_deleted: true}));
    picker.add(row({id: 4, score: 70, chr: 'a', pend: true}));
    picker.add(row({id: 5, score: 60, chr: 'a', flag: true}));
    picker.add(row({id: 6, score: 65, chr: 'a', is_banned: true}));
    picker.add(row({id: 7, score: 40, chr: 'a b'}));
    expect(picker.result()).toEqual([
      {id: 1, score: 50},
      {id: 7, score: 40},
    ]);
  });

  it(`keeps ${CANDIDATES_KEPT}, the newer first on a tie`, () => {
    const picker = createBackgroundPicker();
    for (const [id, score] of [
      [1, 10],
      [2, 30],
      [3, 30],
      [4, 5],
      [5, 20],
    ]) {
      picker.add(row({id, score}));
    }
    expect(picker.result().map(c => [c.id, c.score])).toEqual([
      [3, 30],
      [2, 30],
      [5, 20],
    ]);
  });
});

describe('wholeMonths', () => {
  const month = (date: string) => ({date, count: 1, cumulative: 1});

  it('leaves out the month in progress', () => {
    const months = [month('2026-11-01'), month('2026-12-01')];
    expect(wholeMonths(months, NOW, 'UTC')).toEqual([month('2026-11-01')]);
  });

  it('keeps a line that already ends before it, and an only month', () => {
    const past = [month('2026-10-01'), month('2026-11-01')];
    expect(wholeMonths(past, NOW, 'UTC')).toBe(past);
    const only = [month('2026-12-01')];
    expect(wholeMonths(only, NOW, 'UTC')).toBe(only);
    expect(wholeMonths([], NOW, 'UTC')).toEqual([]);
  });
});

describe('monthsFromDays', () => {
  it('runs from the first month to the current one', () => {
    const months = monthsFromDays(
      ['2026-09-30', '2026-09-01', '2026-11-15'],
      NOW,
      'UTC',
    );
    expect(months.map(m => [m.date, m.count])).toEqual([
      ['2026-09-01', 2],
      ['2026-10-01', 0],
      ['2026-11-01', 1],
      ['2026-12-01', 0],
    ]);
  });

  it('gives nothing for no days', () => {
    expect(monthsFromDays([], NOW, 'UTC')).toEqual([]);
  });
});

describe('loadProfileCard', () => {
  it('reads the synced rows and asks only for the picture', async () => {
    const local = localOf([
      row({id: 1, score: 9, chr: 'reimu', cpy: 'touhou'}),
      row({id: 2, score: 40, chr: 'reimu', cpy: 'touhou'}),
      row({id: 3, score: 30, chr: 'reimu', cpy: 'touhou', rating: 'e'}),
      row({id: 4, score: 99, chr: 'marisa', cpy: 'touhou'}),
      row({id: 5, score: 20, chr: 'reimu', cpy: 'touhou', is_deleted: true}),
    ]);
    // id 2's image is withheld from this viewer (a banned or restricted post).
    const req = fakeRequests(() => [{id: 2}, imageOf(1)]);
    const signature = {name: 'reimu', uploads: 4, posts: 20};
    const opts = options({local, signature});
    const card = await loadProfileCard('u', 5, req, opts);
    expect(req.urls).toEqual([
      expect.stringContaining('/posts.json?tags=id:2,1&limit=2'),
    ]);
    expect(card).toMatchObject({
      character: 'reimu',
      copyright: 'touhou',
      background: {postId: 1, url: 'https://cdn.donmai.us/720x720/1.webp'},
      ratings: {g: 4, s: 0, q: 0, e: 1},
      // The character's work: the copyright's own share is not given.
      copyrightUploads: null,
      base: 5,
      source: 'local',
      partial: false,
    });
    expect(card.trend).toMatchObject({state: 'ready'});
  });

  it('names and pictures the signature character before the most uploaded', async () => {
    const local = localOf([
      row({id: 1, score: 90, chr: 'producer', cpy: 'idolmaster'}),
      row({id: 2, score: 80, chr: 'producer', cpy: 'idolmaster'}),
      row({id: 3, score: 70, chr: 'producer', cpy: 'idolmaster'}),
      row({id: 4, score: 60, chr: 'producer', cpy: 'idolmaster'}),
      row({id: 5, score: 10, chr: 'kotone', cpy: 'idolmaster'}),
      row({id: 6, score: 20, chr: 'kotone', cpy: 'gakuen'}),
      row({id: 7, score: 30, chr: 'kotone', cpy: 'gakuen'}),
    ]);
    const req = fakeRequests(() => [imageOf(7), imageOf(6), imageOf(5)]);
    const card = await loadProfileCard(
      'u',
      7,
      req,
      options({
        local,
        known: {character: 'producer', copyright: 'idolmaster'},
        signature: {name: 'kotone', uploads: 3, posts: 9},
      }),
    );
    expect(card).toMatchObject({
      character: 'kotone',
      signature: {uploads: 3, posts: 9},
      // The work she is from, not the one uploaded most.
      copyright: 'gakuen',
      background: {postId: 7},
    });
    expect(req.urls[0]).toContain('tags=id:7,6,5&');
  });

  it('has no picture without a signature character', async () => {
    const local = localOf([
      row({id: 1, score: 9, chr: 'reimu'}),
      row({id: 2, score: 40, chr: 'reimu'}),
      row({id: 3, score: 99, chr: 'reimu'}),
    ]);
    const req = fakeRequests(url => new Error(`unexpected ${url}`));
    const card = await loadProfileCard(
      'u',
      3,
      req,
      options({local, signature: null}),
    );
    expect(req.urls).toEqual([]);
    // Named as the most uploaded one, not called a signature.
    expect(card.character).toBe('reimu');
    expect(card.signature).toBeUndefined();
    expect(card.background).toBeNull();
    expect(card.partial).toBe(false);
  });

  it('names and pictures the main character without a signature one', async () => {
    const local = localOf([
      // Of two characters, and scored best: not a picture of the main one.
      row({id: 1, chr: 'miku rin', cpy: 'vocaloid', score: 99}),
      ...Array.from({length: 119}, (_, i) =>
        row({id: 2 + i, chr: 'miku', cpy: 'vocaloid', score: i}),
      ),
      ...Array.from({length: 180}, (_, i) => row({id: 500 + i})),
    ]);
    const requests = fakeRequests(url =>
      /id:/.test(url) ? [imageOf(120)] : [],
    );
    const opts = options({local, signature: null});
    const card = await loadProfileCard('u', 300, requests, opts);
    expect(card).toMatchObject({
      character: 'miku',
      mainUploads: {count: 120, estimated: false},
      copyright: 'vocaloid',
      background: {postId: 120},
      partial: false,
    });
    expect(card.signature).toBeUndefined();
    expect(requests.urls).toHaveLength(1);

    // A signature character goes before the main one.
    const signature = {name: 'rin', uploads: 1, posts: 2};
    const signed = options({local, signature});
    const other = await loadProfileCard('u', 300, requests, signed);
    expect(other.character).toBe('rin');
    expect(other.mainUploads).toBeUndefined();
  });

  it('keeps the logo when no upload is of the main character alone', async () => {
    const rows = Array.from({length: 120}, (_, i) =>
      row({id: 1 + i, chr: 'trainer horse', cpy: 'umamusume'}),
    );
    // The best upload of any character is not the main one's picture.
    const local = localOf([...rows, row({id: 900, chr: 'other', score: 99})]);
    const requests = fakeRequests(() => []);
    const opts = options({local, signature: null});
    const card = await loadProfileCard('u', 121, requests, opts);
    expect(card.mainUploads?.count).toBe(120);
    expect(card.background).toBeNull();
    expect(card.partial).toBe(false);
    expect(requests.urls).toEqual([]);
  });

  it('is partial when it could not tell which tag is a form', async () => {
    const rows = Array.from({length: 120}, (_, i) =>
      row({id: 1 + i, chr: 'a'}),
    );
    const requests = fakeRequests(() => []);
    requests.topLevel = async () => {
      throw new Error('HTTP 500');
    };
    const opts = options({local: localOf(rows), signature: null});
    const card = await loadProfileCard('u', 120, requests, opts);
    expect(card).toMatchObject({character: 'a', partial: true});
    expect(card.mainUploads).toBeUndefined();
  });

  it('pictures the best upload when none is of the signature alone', async () => {
    const local = localOf([
      row({id: 1, score: 9, chr: 'reimu marisa'}),
      row({id: 4, score: 99}),
    ]);
    const req = fakeRequests(() => [imageOf(4)]);
    const signature = {name: 'reimu', uploads: 1, posts: 2};
    const opts = options({local, signature});
    const card = await loadProfileCard('u', 2, req, opts);
    expect(req.urls).toEqual([expect.stringContaining('id:4,1&')]);
    expect(card.background?.postId).toBe(4);
  });

  it('pictures the signature character alone, a solo upload first', async () => {
    const chr = 'sensei_(ba)';
    const local = localOf([
      row({id: 1, score: 92, chr: `${chr} mob_(ba)`}),
      row({id: 2, score: 42, chr}),
      row({id: 3, score: 22, chr: `${chr} doodle_sensei_(ba)`}),
      row({id: 4, score: 30, chr, pend: true}),
    ]);
    const req = fakeRequests(() => [
      {...imageOf(2), tag_string_general: '1boy'},
      {...imageOf(3), tag_string_general: '1boy solo'},
      {...imageOf(4), tag_string_general: 'solo', is_pending: true},
    ]);
    const signature = {name: chr, uploads: 4, posts: 20};
    const opts = options({local, signature});
    const card = await loadProfileCard('u', 4, req, opts);
    expect(req.urls).toEqual([expect.stringContaining('tags=id:2,4,3&')]);
    expect(card.background?.postId).toBe(3);
  });

  it('sends a logged-in viewer two reports and no picture search', async () => {
    const req = fakeRequests(url => {
      if (url.includes('category]=4')) {
        return {
          post_count: 100,
          related_tags: [
            {tag: {name: 'reimu', post_count: 70_000}, frequency: 0.5},
          ],
        };
      }
      if (url.includes('category]=3')) {
        return {related_tags: [{tag: {name: 'touhou'}, frequency: 0.9}]};
      }
      if (url.includes('group]=rating')) {
        return [
          {rating: 'g', posts: 60},
          {rating: 's', posts: 40},
        ];
      }
      if (url.includes('period]=month')) {
        return [
          {date: '2026-12-01', posts: 3},
          {date: '2026-11-01', posts: 0},
          {date: '2026-10-01', posts: 7},
          {date: '2026-09-01', posts: 0},
        ];
      }
      return new Error(`unexpected ${url}`);
    });
    const card = await loadProfileCard('u', 100, req, options({}));
    expect(card).toMatchObject({
      character: 'reimu',
      copyright: 'touhou',
      background: null,
      ratings: {g: 60, s: 40, q: 0, e: 0},
      // 0.9 of the 100 uploads: all of them were read, not a sample.
      copyrightUploads: {count: 90, estimated: false},
      base: 100,
      source: 'reports',
      partial: false,
    });
    // October and November: December is still in progress.
    expect(
      card.trend.state === 'ready' && card.trend.months.map(m => m.date),
    ).toEqual(['2026-10-01', '2026-11-01']);
    expect(req.counted).toEqual([]);
    expect(
      req.urls
        .filter(u => u.startsWith('/reports/'))
        .every(u => u.includes('user:u status:any')),
    ).toBe(true);
  });

  it('counts four times for a logged-out viewer, no reports, no trend', async () => {
    document.body.setAttribute('data-current-user-level', '0');
    const req = fakeRequests(url => {
      if (url.includes('related_tag')) return {related_tags: []};
      return new Error(`unexpected ${url}`);
    });
    const card = await loadProfileCard(
      'u',
      105,
      req,
      options({anonymous: true}),
    );
    expect(req.counted).toEqual([
      'user:u rating:g',
      'user:u rating:s',
      'user:u rating:q',
      'user:u rating:e',
    ]);
    expect(req.urls.some(u => u.startsWith('/reports/'))).toBe(false);
    expect(card).toMatchObject({
      character: null,
      background: null,
      ratings: {g: 25, s: 25, q: 25, e: 25},
      copyrightUploads: null,
      base: 100,
      trend: {state: 'locked'},
      source: 'counts',
      partial: false,
    });
  });

  it('takes the count of a cached pie for a user not synced', async () => {
    const req = fakeRequests(() => []);
    const card = await loadProfileCard(
      'u',
      100,
      req,
      options({
        known: {character: 'reimu', copyright: 'touhou', copyrightCount: 40},
      }),
    );
    expect(card.copyrightUploads).toEqual({count: 40, estimated: false});
    expect(card.character).toBe('reimu');
    expect(req.urls.some(u => u.includes('category]=3'))).toBe(false);
  });

  it('names and pictures the signature character of a user not synced', async () => {
    const req = fakeRequests(url => {
      if (url.includes('category]=4')) {
        return {
          post_count: 2989,
          related_tags: [
            {tag: {name: 'elysia', post_count: 9000}, frequency: 300 / 2989},
            {tag: {name: 'sara', post_count: 168}, frequency: 101 / 2989},
          ],
        };
      }
      if (url.includes('tags=user:u sara')) {
        return [
          {id: 7, score: 9, tag_string_character: 'sara elysia'},
          {id: 8, score: 5, tag_string_character: 'sara'},
        ];
      }
      if (url.includes('category]=3')) {
        const work = {tag: {name: 'honkai'}, frequency: 1};
        return {related_tags: [work]};
      }
      if (url.includes('tags=id:8&')) return [imageOf(8)];
      return [];
    });
    const card = await loadProfileCard('u', 2989, req, options({}));
    expect(card).toMatchObject({
      character: 'sara',
      signature: {uploads: 101, posts: 168},
      copyright: 'honkai',
      copyrightUploads: null,
      background: {postId: 8},
      source: 'reports',
    });
    // One copyright search, of her uploads and not of all of them.
    const works = req.urls.filter(u => u.includes('category]=3'));
    expect(works).toEqual([expect.stringContaining('query]=user:u sara&')]);
  });

  it('asks for the work and the picture together', async () => {
    let answerWork = (_: unknown) => {};
    const work = new Promise(resolve => (answerWork = resolve));
    const req = fakeRequests(url => {
      if (url.includes('category]=4')) {
        return {
          post_count: 2989,
          related_tags: [
            {tag: {name: 'sara', post_count: 168}, frequency: 101 / 2989},
          ],
        };
      }
      if (url.includes('category]=3')) return work;
      if (url.includes('tags=user:u sara')) {
        return [{id: 8, score: 5, tag_string_character: 'sara'}];
      }
      if (url.includes('tags=id:8&')) return [imageOf(8)];
      return [];
    });
    const loading = loadProfileCard('u', 2989, req, options({}));
    // The work has not come, and the picture is already looked up.
    await vi.waitFor(() =>
      expect(req.urls.some(u => u.includes('tags=id:8&'))).toBe(true),
    );
    answerWork({related_tags: [{tag: {name: 'honkai'}, frequency: 1}]});
    expect(await loading).toMatchObject({
      copyright: 'honkai',
      background: {postId: 8},
      partial: false,
    });
  });

  it('is partial when the work could not be asked', async () => {
    const req = fakeRequests(url => {
      if (url.includes('category]=3')) return new Error('HTTP 500');
      if (!url.includes('category]=4')) return [];
      const sara = {name: 'sara', post_count: 168};
      return {post_count: 200, related_tags: [{tag: sara, frequency: 0.6}]};
    });
    const card = await loadProfileCard('u', 200, req, options({}));
    expect(card).toMatchObject({
      character: 'sara',
      copyright: null,
      partial: true,
    });
  });

  it('estimates the copyright share only past what Danbooru reads', async () => {
    const req = fakeRequests(url =>
      url.includes('category]=3')
        ? {related_tags: [{tag: {name: 'touhou'}, frequency: 0.5}]}
        : [],
    );
    const card = await loadProfileCard('u', 9000, req, options({}));
    expect(card.copyrightUploads).toEqual({count: 4500, estimated: true});
  });

  it('counts the original works from the rows, or asks once', async () => {
    const requests = fakeRequests(url =>
      url.startsWith('/posts.json') ? [] : {related_tags: []},
    );
    const local = localOf(
      Array.from({length: 1_200}, (_, i) =>
        row({id: i + 1, cpy: i < 1_000 ? 'original' : 'touhou'}),
      ),
    );
    const synced = await loadProfileCard(
      'u',
      9_999,
      requests,
      options({local}),
    );
    expect(synced.original).toEqual({uploads: 1_000, total: 1_200});
    expect(requests.counted).toEqual([]);

    const load = (total: number, count: ProfileCardRequests['count']) =>
      loadProfileCard('u', total, {...requests, count}, options({}));
    const count = vi.fn(async () => 3_000);
    expect((await load(8_000, count)).original).toEqual({
      uploads: 3_000,
      total: 8_000,
    });
    expect(count.mock.calls).toEqual([['user:u original']]);
    // Too few uploads to earn it: not asked.
    count.mockClear();
    expect((await load(999, count)).original).toBeUndefined();
    expect(count).not.toHaveBeenCalled();
    // A lost count: no badge, and the card is not kept.
    const lost = await load(8_000, () => Promise.reject(new Error('429')));
    expect(lost.original).toBeUndefined();
    expect(lost.partial).toBe(true);
  });

  it('marks a card whose picture was lost partial', async () => {
    const local = localOf([row({id: 1, score: 9, chr: 'reimu'})]);
    const req = fakeRequests(() => new Error('HTTP 502'));
    const signature = {name: 'reimu', uploads: 1, posts: 2};
    const opts = options({local, signature});
    const card = await loadProfileCard('u', 1, req, opts);
    expect(card).toMatchObject({background: null, partial: true});
  });

  it('leaves out what failed and marks the card partial', async () => {
    const req = fakeRequests(url => {
      if (url.includes('group]=rating')) return new Error('HTTP 500');
      if (url.includes('period]=month')) return new Error('HTTP 500');
      if (url.includes('related_tag')) return {related_tags: []};
      return new Error(`unexpected ${url}`);
    });
    const card = await loadProfileCard('u', 10, req, options({}));
    expect(card).toMatchObject({
      background: null,
      ratings: null,
      base: null,
      trend: {state: 'failed'},
      partial: true,
    });
  });
});

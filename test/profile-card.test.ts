// @vitest-environment jsdom
/**
 * The profile card's pure core (v10 stage 4): the picture candidates, the
 * monthly line, and which requests each kind of viewer sends.
 */
import {afterEach, describe, expect, it} from 'vitest';
import {
  CANDIDATES_KEPT,
  createBackgroundPicker,
  loadProfileCard,
  monthsFromDays,
  walkBestScores,
  type CardLocal,
  type ProfileCardOptions,
  type ProfileCardRequests,
} from '../src/core/profile-card';
import {createLocalDistributionCounter} from '../src/core/local-distributions';
import type {PostRecord} from '../src/types';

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

function localOf(rows: PostRecord[]): CardLocal {
  const counter = createLocalDistributionCounter();
  const picker = createBackgroundPicker();
  for (const r of rows) {
    counter.add(r);
    picker.add(r);
  }
  return {
    local: counter.result(),
    days: rows.map(r => r.created_at.slice(0, 10)),
    candidates: picker.result(),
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
      return tags.includes('deleted') ? 5 : 25;
    },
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
    const {byCharacter, any} = picker.result();
    expect(byCharacter.get('a')).toEqual([
      {id: 1, score: 50, characters: 1},
      {id: 7, score: 40, characters: 2},
    ]);
    expect(byCharacter.get('b')).toEqual([{id: 7, score: 40, characters: 2}]);
    expect(any.map(c => c.id)).toEqual([1, 7]);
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
    expect(picker.result().any.map(c => [c.id, c.score])).toEqual([
      [3, 30],
      [2, 30],
      [5, 20],
    ]);
  });

  it('puts the posts with the fewest characters first for a character', () => {
    const picker = createBackgroundPicker();
    picker.add(row({id: 1, score: 69, chr: 'kotone misuzu'}));
    picker.add(row({id: 2, score: 30, chr: 'kotone'}));
    picker.add(row({id: 3, score: 40, chr: 'kotone'}));
    const {byCharacter, any} = picker.result();
    expect(byCharacter.get('kotone')?.map(c => c.id)).toEqual([3, 2, 1]);
    expect(any.map(c => c.id)).toEqual([1, 3, 2]);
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

describe('walkBestScores', () => {
  it('raises the floor until a page comes back short', async () => {
    const full = Array.from({length: 200}, (_, i) => ({
      id: i + 1,
      score: i % 31,
    }));
    const req = fakeRequests(url =>
      url.includes('score:>94')
        ? []
        : url.includes('score:>30')
          ? [
              {id: 900, score: 94},
              {id: 901, score: 50},
            ]
          : full,
    );
    const best = await walkBestScores(
      'user:u reimu rating:g status:active',
      req,
    );
    expect(best.map(c => c.id)).toEqual([900, 901, 186]);
    expect(req.urls).toHaveLength(2);
    expect(req.urls[1]).toContain('score:>30');
  });

  /** 200 posts of two or three characters, the best of two scored 20. */
  const crowded = Array.from({length: 200}, (_, i) => ({
    id: i + 1,
    score: i === 7 ? 20 : i % 2 ? 90 : 10,
    tag_count_character: i === 7 || i % 2 === 0 ? 2 : 3,
  }));

  it('looks on among the posts of the fewest characters', async () => {
    document.body.setAttribute('data-current-user-level', '20');
    const req = fakeRequests(url =>
      url.includes('chartags')
        ? [{id: 900, score: 25, tag_count_character: 2}]
        : crowded,
    );
    const best = await walkBestScores('user:u rover rating:g', req);
    expect(best[0].id).toBe(900);
    expect(best[1].id).toBe(8);
    expect(new URLSearchParams(req.urls[1].split('?')[1]).get('tags')).toBe(
      'user:u rover rating:g chartags:2 score:>20',
    );
  });

  it('leaves chartags out over the tag limit, and stops without a better post', async () => {
    document.body.setAttribute('data-current-user-level', '0');
    const req = fakeRequests(() => crowded);
    const best = await walkBestScores('user:u rover rating:g', req);
    expect(best[0].id).toBe(8);
    expect(req.urls).toHaveLength(2);
    expect(req.urls[1]).not.toContain('chartags');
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
    const card = await loadProfileCard('u', 5, req, options({local}));
    expect(req.urls).toEqual([
      expect.stringContaining('/posts.json?tags=id:2,1&limit=2'),
    ]);
    expect(card).toMatchObject({
      character: 'reimu',
      copyright: 'touhou',
      background: {postId: 1, url: 'https://cdn.donmai.us/720x720/1.webp'},
      ratings: {g: 4, s: 0, q: 0, e: 1},
      deleted: 1,
      base: 5,
      source: 'local',
      partial: false,
    });
    expect(card.trend).toMatchObject({state: 'ready'});
  });

  it('pictures the best of any character past a top one of two posts', async () => {
    const local = localOf([
      row({id: 1, score: 9, chr: 'reimu'}),
      row({id: 2, score: 40, chr: 'reimu'}),
      row({id: 4, score: 99}),
    ]);
    const req = fakeRequests(() => [imageOf(4)]);
    const card = await loadProfileCard('u', 3, req, options({local}));
    expect(req.urls[0]).toContain('id:4,2,1');
    expect(card.background?.postId).toBe(4);
  });

  it('sends a logged-in viewer three reports and walks the scores', async () => {
    const req = fakeRequests(url => {
      if (url.includes('category]=4')) {
        return {related_tags: [{tag: {name: 'reimu'}, frequency: 0.5}]};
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
      if (url.includes('group]=is_deleted')) {
        return [
          {is_deleted: false, posts: 90},
          {is_deleted: true, posts: 10},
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
      if (url.includes('reimu rating:g')) return [{id: 7, score: 12}];
      if (url.includes('id:7')) return [imageOf(7)];
      return new Error(`unexpected ${url}`);
    });
    const card = await loadProfileCard('u', 100, req, options({}));
    expect(card).toMatchObject({
      character: 'reimu',
      copyright: 'touhou',
      background: {postId: 7},
      ratings: {g: 60, s: 40, q: 0, e: 0},
      deleted: 10,
      base: 100,
      source: 'reports',
      partial: false,
    });
    expect(card.trend.state === 'ready' && card.trend.months.length).toBe(3);
    expect(req.counted).toEqual([]);
    expect(
      req.urls
        .filter(u => u.startsWith('/reports/'))
        .every(u => u.includes('user:u status:any')),
    ).toBe(true);
  });

  it('counts five times for a logged-out viewer, no reports, no trend', async () => {
    document.body.setAttribute('data-current-user-level', '0');
    const req = fakeRequests(url => {
      if (url.includes('related_tag')) return {related_tags: []};
      if (url.includes('order:score')) return [imageOf(3)];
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
      'user:u status:deleted',
    ]);
    expect(req.urls.some(u => u.startsWith('/reports/'))).toBe(false);
    expect(card).toMatchObject({
      character: null,
      background: {postId: 3},
      ratings: {g: 25, s: 25, q: 25, e: 25},
      deleted: 5,
      base: 100,
      trend: {state: 'locked'},
      source: 'counts',
      partial: false,
    });
  });

  it('leaves out what failed and marks the card partial', async () => {
    const req = fakeRequests(url => {
      if (url.includes('group]=rating')) return new Error('HTTP 500');
      if (url.includes('period]=month')) return new Error('HTTP 500');
      if (url.includes('related_tag')) return {related_tags: []};
      if (url.includes('order:score')) return new Error('HTTP 502');
      if (url.includes('is_deleted')) return [{is_deleted: true, posts: 2}];
      return new Error(`unexpected ${url}`);
    });
    const card = await loadProfileCard('u', 10, req, options({}));
    expect(card).toMatchObject({
      background: null,
      ratings: null,
      deleted: 2,
      base: null,
      trend: {state: 'failed'},
      partial: true,
    });
  });
});

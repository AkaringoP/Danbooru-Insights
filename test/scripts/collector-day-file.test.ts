import {describe, expect, it} from 'vitest';

import {
  type ApiPost,
  dayFilePath,
  dayFilePosts,
  daySearch,
  judgeReading,
  latestCollectableDay,
  missingDays,
  daysFrom,
  nextDay,
  POST_STATE,
  recapYearOf,
  sourceHost,
  toDayFile,
} from '../../scripts/collector/day-file';
import {sourceHostOf} from '../../src/core/source-sites';

function post(id: number, over: Partial<ApiPost> = {}): ApiPost {
  return {
    id,
    uploader_id: 7,
    approver_id: null,
    created_at: '2026-12-16T03:00:00.000-05:00',
    updated_at: '2026-12-18T10:00:00.500-05:00',
    rating: 'g',
    score: 10,
    up_score: 11,
    down_score: -1,
    fav_count: 20,
    tag_string_general: '1girl solo',
    tag_string_character: 'hatsune_miku',
    tag_string_copyright: 'vocaloid',
    tag_string_artist: 'someone',
    tag_string_meta: 'highres',
    source: 'https://www.pixiv.net/artworks/1',
    file_ext: 'jpg',
    file_size: 123_456,
    image_width: 1200,
    image_height: 1600,
    is_deleted: false,
    is_banned: false,
    is_pending: false,
    is_flagged: false,
    parent_id: null,
    has_children: false,
    ...over,
  };
}

const META = {
  readFrom: '2026-12-24T00:00:00.000Z',
  readTo: '2026-12-24T00:00:52.000Z',
  count: 2,
};

describe('judgeReading', () => {
  it('checks the posts read against the count', () => {
    expect(judgeReading(4200, 4200)).toBe('whole');
    // Posts added between the reading and the count's cache.
    expect(judgeReading(4201, 4200)).toBe('whole');
    expect(judgeReading(200, 4200)).toBe('short');
    expect(judgeReading(0, 0)).toBe('whole');
  });

  it('takes posts without a count unchecked, and none at all as no reading', () => {
    expect(judgeReading(4200, null)).toBe('unchecked');
    expect(judgeReading(0, null)).toBe('empty');
  });
});

describe('Recap years and paths', () => {
  it('counts December for the next Recap', () => {
    expect(recapYearOf('2025-12-01')).toBe(2026);
    expect(recapYearOf('2026-11-30')).toBe(2026);
    expect(recapYearOf('2026-12-01')).toBe(2027);
    expect(recapYearOf('2027-01-01')).toBe(2027);
  });

  it('puts a day under its Recap year', () => {
    expect(dayFilePath('2026-12-01')).toBe('2027/2026-12-01.json.gz');
    expect(dayFilePath('2026-11-30')).toBe('2026/2026-11-30.json.gz');
  });

  it('refuses what is not a day', () => {
    expect(() => recapYearOf('2026-02-30')).toThrow('Not a day');
    expect(() => recapYearOf('2026-2-3')).toThrow('Not a day');
  });
});

describe('days to read', () => {
  it('searches one UTC day, the next midnight left out', () => {
    expect(daySearch('2026-12-31')).toBe(
      'date:2026-12-31T00:00:00Z...2027-01-01T00:00:00Z status:any',
    );
  });

  it('steps over a month and a leap day', () => {
    expect(nextDay('2026-11-30')).toBe('2026-12-01');
    expect(nextDay('2028-02-28')).toBe('2028-02-29');
    expect(daysFrom('2026-11-13', '2026-11-13')).toBe(0);
    expect(daysFrom('2026-11-13', '2027-02-11')).toBe(90);
    expect(daysFrom('2028-02-28', '2028-03-01')).toBe(2);
    expect(() => daysFrom('2026-11-13', 'soon')).toThrow('Not a day');
  });

  it('reads no day younger than the lag, by UTC days', () => {
    const now = new Date('2026-12-24T00:30:00Z');
    expect(latestCollectableDay(now, 7)).toBe('2026-12-17');
    expect(latestCollectableDay(new Date('2026-12-23T23:59:59Z'), 7)).toBe(
      '2026-12-16',
    );
    expect(() => latestCollectableDay(now, 0)).toThrow('lagDays');
  });

  it('lists the days not stored yet, oldest first', () => {
    const have = new Set(['2026-11-30', '2026-12-02']);
    expect(missingDays('2026-11-29', '2026-12-03', have)).toEqual([
      '2026-11-29',
      '2026-12-01',
      '2026-12-03',
    ]);
    expect(missingDays('2026-12-03', '2026-12-01', have)).toEqual([]);
  });
});

describe('toDayFile', () => {
  it('keeps every field and reads back the same posts', () => {
    const second = post(5, {
      uploader_id: 9,
      approver_id: 3,
      created_at: '2026-12-16T23:59:59.900Z',
      rating: null,
      tag_string_general: 'solo',
      tag_string_character: '',
      source: null,
      file_ext: 'png',
      is_pending: true,
      is_flagged: true,
      parent_id: 1,
      has_children: true,
    });
    const file = toDayFile('2026-12-16', [second, post(4)], META);

    expect(file.id).toEqual([4, 5]);
    expect(file.r).toBe('g?');
    expect(file.t).toEqual([8 * 3600, 86_399]);
    // "solo" is written once and referred to by both posts.
    expect(file.tags.filter(tag => tag === 'solo')).toHaveLength(1);
    expect(file.hosts).toEqual(['pixiv.net', '']);

    const [first, last] = dayFilePosts(file);
    expect(first).toMatchObject({
      id: 4,
      uploaderId: 7,
      approverId: 0,
      createdAt: Date.parse('2026-12-16T08:00:00Z'),
      updatedAt: Date.parse('2026-12-18T15:00:00Z'),
      rating: 'g',
      score: 10,
      upScore: 11,
      downScore: -1,
      favCount: 20,
      state: 0,
      width: 1200,
      height: 1600,
      fileSize: 123_456,
      fileExt: 'jpg',
      sourceHost: 'pixiv.net',
      artists: ['someone'],
      copyrights: ['vocaloid'],
      characters: ['hatsune_miku'],
      meta: ['highres'],
      general: ['1girl', 'solo'],
    });
    expect(last).toMatchObject({
      id: 5,
      uploaderId: 9,
      approverId: 3,
      rating: '?',
      fileExt: 'png',
      sourceHost: '',
      characters: [],
      general: ['solo'],
      state:
        POST_STATE.pending |
        POST_STATE.flagged |
        POST_STATE.child |
        POST_STATE.parent,
    });
  });

  it('says when it was read and how many posts the day had', () => {
    const file = toDayFile('2026-12-16', [post(4)], META);
    expect(file).toMatchObject({
      day: '2026-12-16',
      readFrom: '2026-12-24T00:00:00.000Z',
      readTo: '2026-12-24T00:00:52.000Z',
      total: 1,
      count: 2,
    });
  });

  it('leaves deleted and banned posts out, and counts them', () => {
    const posts = [
      post(1),
      post(2, {is_deleted: true}),
      post(3, {is_banned: true}),
      post(4, {is_flagged: true}),
    ];
    const file = toDayFile('2026-12-16', posts, META);
    expect(file.id).toEqual([1, 4]);
    expect(file.total).toBe(4);
    expect(file.u).toHaveLength(2);
    expect(file.g).toHaveLength(2);
    // A tag only a left-out post had is not written.
    const only = post(5, {is_deleted: true, tag_string_general: 'rare_tag'});
    expect(toDayFile('2026-12-16', [post(1), only], META).tags).not.toContain(
      'rare_tag',
    );
  });

  it('refuses a deleted post of another day too', () => {
    const late = post(9, {
      is_deleted: true,
      created_at: '2026-12-17T00:00:00.000Z',
    });
    expect(() => toDayFile('2026-12-16', [late], META)).toThrow('Post 9');
  });

  it('keeps one copy of a post two pages returned', () => {
    const file = toDayFile('2026-12-16', [post(4), post(4), post(3)], META);
    expect(file.id).toEqual([3, 4]);
  });

  it('refuses a post of another day', () => {
    const late = post(9, {created_at: '2026-12-17T00:00:00.000Z'});
    expect(() => toDayFile('2026-12-16', [late], META)).toThrow(
      'is not of 2026-12-16 UTC',
    );
    const early = post(9, {created_at: '2026-12-15T18:59:59.999-05:00'});
    expect(() => toDayFile('2026-12-16', [early], META)).toThrow('Post 9');
  });

  it('refuses a file of another version', () => {
    const file = {...toDayFile('2026-12-16', [post(1)], META), v: 99};
    expect(() => dayFilePosts(file)).toThrow('version 99');
  });
});

describe('sourceHost', () => {
  it('follows the userscript rule', () => {
    const sources = [
      'https://www.pixiv.net/artworks/1',
      'HTTPS://X.com/a/status/1',
      'https://example.com./x',
      'self-made',
      'file.png',
      'https://',
      '  ',
      '',
    ];
    for (const source of sources) {
      expect(sourceHost(source)).toBe(sourceHostOf(source));
    }
    expect(sourceHost(null)).toBe('');
  });
});

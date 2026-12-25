/**
 * The taste timeline's counts: posts per year and, per year, the posts of
 * each copyright and character tag, from the dashboard's one row scan.
 */
import {describe, expect, it} from 'vitest';
import {
  TASTE_CANDIDATES_PER_YEAR,
  TASTE_MAX_SERIES,
  bestPostByYear,
  buildTasteKind,
  createYearTagCounter,
  tasteCandidates,
} from '../src/core/taste-timeline';
import type {PostRecord} from '../src/types';

let nextId = 1;
const row = (fields: Partial<PostRecord>): PostRecord => ({
  id: nextId++,
  uploader_id: 42,
  no: 1,
  created_at: '2025-01-01T00:00:00-05:00',
  score: 0,
  rating: 'g',
  tag_count_general: 20,
  is_deleted: false,
  is_banned: false,
  chr: '',
  cpy: '',
  ...fields,
});

function count(rows: PostRecord[]) {
  const counter = createYearTagCounter();
  for (const r of rows) counter.add(r);
  return counter.result();
}

describe('createYearTagCounter', () => {
  it('counts posts per year, years oldest first whatever the row order', () => {
    const c = count([
      row({created_at: '2024-05-01T10:00:00+09:00'}),
      row({created_at: '2022-01-01T00:00:00+09:00'}),
      row({created_at: '2024-12-31T23:59:59+09:00'}),
    ]);
    expect([...c.posts]).toEqual([
      ['2022', 1],
      ['2024', 2],
    ]);
  });

  it('reads the year as written, in the account zone, not the browser clock', () => {
    // 23:30 on 31 December in the account's zone is already 2025 in UTC.
    const c = count([row({created_at: '2024-12-31T23:30:00-05:00'})]);
    expect([...c.posts.keys()]).toEqual(['2024']);
  });

  it('counts each copyright and character tag per year, once a post', () => {
    const c = count([
      row({
        created_at: '2023-03-01T00:00:00Z',
        cpy: 'fate/grand_order fate_(series)',
        chr: 'mash_kyrielight  mash_kyrielight',
      }),
      row({created_at: '2023-04-01T00:00:00Z', cpy: 'touhou', chr: 'cirno'}),
      row({created_at: '2024-01-01T00:00:00Z', cpy: 'touhou'}),
    ]);
    expect(c.copyrights.get('2023')).toEqual(
      new Map([
        ['fate/grand_order', 1],
        ['fate_(series)', 1],
        ['touhou', 1],
      ]),
    );
    expect(c.copyrights.get('2024')).toEqual(new Map([['touhou', 1]]));
    expect(c.characters.get('2023')).toEqual(
      new Map([
        ['mash_kyrielight', 1],
        ['cirno', 1],
      ]),
    );
  });

  it('gives a year without such tags empty maps, not a missing year', () => {
    const c = count([row({created_at: '2021-06-01T00:00:00Z'})]);
    expect(c.copyrights.get('2021')).toEqual(new Map());
    expect(c.characters.get('2021')).toEqual(new Map());
  });

  it('leaves out a row without a readable date', () => {
    const c = count([row({created_at: ''}), row({created_at: 'bad'})]);
    expect(c.posts.size).toBe(0);
    expect(c.copyrights.size).toBe(0);
  });

  it('returns copies the counter no longer changes', () => {
    const counter = createYearTagCounter();
    counter.add(row({cpy: 'touhou'}));
    const first = counter.result();
    counter.add(row({cpy: 'touhou'}));
    expect(first.posts.get('2025')).toBe(1);
    expect(first.copyrights.get('2025')?.get('touhou')).toBe(1);
  });
});

const tags = (entries: Record<string, number>) =>
  new Map(Object.entries(entries));

describe('tasteCandidates', () => {
  it("lists each year's most uploaded tags once", () => {
    const byYear = new Map([
      ['2020', tags({touhou: 5, original: 3})],
      ['2021', tags({touhou: 2, genshin_impact: 9})],
    ]);
    expect(tasteCandidates(byYear).sort()).toEqual([
      'genshin_impact',
      'original',
      'touhou',
    ]);
  });

  it(`stops at ${TASTE_CANDIDATES_PER_YEAR} a year`, () => {
    const many: Record<string, number> = {};
    for (let i = 0; i < 30; i++)
      many[`t${String(i).padStart(2, '0')}`] = 100 - i;
    const names = tasteCandidates(new Map([['2020', tags(many)]]));
    expect(names).toHaveLength(TASTE_CANDIDATES_PER_YEAR);
    expect(names).toContain('t00');
    expect(names).not.toContain('t29');
  });
});

describe('buildTasteKind', () => {
  const all = () => true;

  it("lists each year's top three, most uploaded first", () => {
    const byYear = new Map([
      ['2020', tags({a: 1, b: 5, c: 3, d: 2})],
      ['2021', tags({a: 4})],
    ]);
    const kind = buildTasteKind(['2020', '2021'], [10, 4], byYear, all);
    expect(kind.top).toEqual([
      [
        {tag: 'b', count: 5},
        {tag: 'c', count: 3},
        {tag: 'd', count: 2},
      ],
      [{tag: 'a', count: 4}],
    ]);
  });

  it('leaves out a tag that implies another, as the pies do', () => {
    const byYear = new Map([
      ['2020', tags({'fate/grand_order': 6, 'fate_(series)': 6, touhou: 2})],
    ]);
    const kind = buildTasteKind(
      ['2020'],
      [10],
      byYear,
      tag => tag !== 'fate/grand_order',
    );
    expect(kind.top[0].map(t => t.tag)).toEqual(['fate_(series)', 'touhou']);
    expect(kind.series.map(s => s.tag)).not.toContain('fate/grand_order');
  });

  it("draws every year's top tags with their counts in every year", () => {
    const byYear = new Map([
      ['2020', tags({kancolle: 8, touhou: 1})],
      ['2021', tags({touhou: 3, kancolle: 1})],
    ]);
    const kind = buildTasteKind(['2020', '2021'], [9, 4], byYear, all);
    expect(kind.series).toEqual([
      {tag: 'kancolle', counts: [8, 1]},
      {tag: 'touhou', counts: [1, 3]},
    ]);
  });

  it(`keeps the ${TASTE_MAX_SERIES} tags with the highest share of a year`, () => {
    // Ten years, each led by a tag of its own; the small early years' leads
    // hold the larger shares.
    const years = Array.from({length: 10}, (_, i) => String(2010 + i));
    const posts = years.map((_, i) => 10 * (i + 1));
    const byYear = new Map(
      years.map((y, i) => [y, tags({[`lead${i}`]: 9, filler: 1})]),
    );
    const kind = buildTasteKind(years, posts, byYear, all);
    expect(kind.series).toHaveLength(TASTE_MAX_SERIES);
    // lead0 holds 90% of 2010; lead9 holds 9% of 2019.
    expect(kind.series.map(s => s.tag)).toContain('lead0');
    expect(kind.series.map(s => s.tag)).not.toContain('lead9');
  });

  it('lists the tags whose share rose from the year before, most first', () => {
    const byYear = new Map([
      ['2020', tags({kancolle: 8, touhou: 1})],
      ['2021', tags({blue_archive: 5, touhou: 3, 'blue_archive_(sub)': 2})],
      ['2022', tags({touhou: 4, blue_archive: 1})],
    ]);
    const kind = buildTasteKind(
      ['2020', '2021', '2022'],
      [9, 8, 5],
      byYear,
      tag => tag !== 'blue_archive_(sub)',
    );
    expect(kind.rising).toEqual([
      // The first year has no year before.
      [],
      // 0 → 62.5% before 11.1% → 37.5%; a tag that implies another is
      // left out here too.
      [
        {tag: 'blue_archive', count: 5, before: 0},
        {tag: 'touhou', count: 3, before: 1},
      ],
      // touhou 37.5% → 80%; blue_archive fell.
      [{tag: 'touhou', count: 4, before: 3}],
    ]);
    expect(kind.tags).toEqual([2, 3, 2]);
  });

  it('counts a rise in shares, not in uploads, and only a point or more', () => {
    const byYear = new Map([
      ['2020', tags({steady: 50, grown: 10, slight: 100})],
      // Twice the uploads: steady doubled and kept its share.
      ['2021', tags({steady: 100, grown: 60, slight: 203})],
    ]);
    const kind = buildTasteKind(['2020', '2021'], [1000, 2000], byYear, all);
    // grown 1% → 3%; slight 10% → 10.15%, under a point.
    expect(kind.rising[1]).toEqual([{tag: 'grown', count: 60, before: 10}]);
  });

  it('names the clear falls and the tags that took their share', () => {
    const byYear = new Map([
      ['2020', tags({main: 80, side: 15, small: 5})],
      // main 80% → 40%; taker 0 → 45% and side 15% → 17% rose.
      ['2021', tags({main: 40, taker: 45, side: 17})],
      // Nothing moved by five points.
      ['2022', tags({main: 42, taker: 44, side: 14})],
    ]);
    const kind = buildTasteKind(
      ['2020', '2021', '2022'],
      [100, 100, 100],
      byYear,
      all,
    );
    expect(kind.falling).toEqual([
      null,
      {
        // small fell by five points too, less than main.
        falls: [
          {tag: 'main', count: 40, before: 80},
          {tag: 'small', count: 0, before: 5},
        ],
        // side rose too, but not a third of taker's rise.
        to: ['taker'],
        most: true,
      },
      null,
    ]);
  });

  it('says so when the share went to nobody in particular', () => {
    const spread = Object.fromEntries(
      Array.from({length: 60}, (_, i) => [`s${i}`, 1]),
    );
    const byYear = new Map([
      ['2020', tags({main: 90, other: 10})],
      // main 90% → 30%; other 10% → 20%, a sixth of the fall.
      ['2021', tags({main: 30, other: 20, ...spread})],
      // main gone, and nothing rose by a point: 200 tags of one upload.
      [
        '2022',
        tags(
          Object.fromEntries(Array.from({length: 200}, (_, i) => [`z${i}`, 1])),
        ),
      ],
    ]);
    const kind = buildTasteKind(
      ['2020', '2021', '2022'],
      [100, 100, 200],
      byYear,
      all,
    );
    expect(kind.falling[1]).toEqual({
      falls: [{tag: 'main', count: 30, before: 90}],
      to: ['other'],
      most: false,
    });
    expect(kind.falling[2]).toMatchObject({to: [], most: false});
    expect(kind.falling[2]?.falls.map(f => f.tag)).toEqual(['main', 'other']);
  });

  it('keeps the three largest rises', () => {
    const byYear = new Map([
      ['2020', tags({old: 100})],
      ['2021', tags({a: 40, b: 30, c: 20, d: 10})],
    ]);
    const kind = buildTasteKind(['2020', '2021'], [100, 100], byYear, all);
    expect(kind.rising[1].map(r => r.tag)).toEqual(['a', 'b', 'c']);
  });

  it('gives an empty year an empty top', () => {
    const kind = buildTasteKind(
      ['2020'],
      [3],
      new Map([['2020', tags({})]]),
      all,
    );
    expect(kind).toEqual({
      series: [],
      top: [[]],
      rising: [[]],
      falling: [null],
      tags: [0],
    });
  });
});

describe('bestPostByYear', () => {
  it("picks each year's highest score, the earliest on a tie", () => {
    const points = [
      {id: 1, d: 100, s: 5},
      {id: 2, d: 200, s: 9},
      {id: 3, d: 50, s: 9},
      {id: 4, d: 300, s: 1},
    ];
    const days = ['2020-01-01', '2020-02-01', '2020-03-01', '2022-01-01'];
    expect(bestPostByYear(['2020', '2021', '2022'], points, days)).toEqual([
      {id: 3, score: 9},
      null,
      {id: 4, score: 1},
    ]);
  });
});

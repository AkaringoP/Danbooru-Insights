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

  it('lists the tags first uploaded in a year, none for the first', () => {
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
    expect(kind.fresh).toEqual([
      [],
      // A tag that implies another is left out here too.
      [{tag: 'blue_archive', count: 5}],
      [],
    ]);
    expect(kind.tags).toEqual([2, 3, 2]);
  });

  it('does not call a tag new that an earlier year had outside its top', () => {
    const many = Object.fromEntries(
      Array.from({length: 12}, (_, i) => [
        `t${String(i).padStart(2, '0')}`,
        20 - i,
      ]),
    );
    const byYear = new Map([
      // t11 is the twelfth of 2020: past the ten looked at, but uploaded.
      ['2020', tags(many)],
      ['2021', tags({t11: 9, newcomer: 4})],
    ]);
    const kind = buildTasteKind(['2020', '2021'], [50, 13], byYear, all);
    expect(kind.fresh[1]).toEqual([{tag: 'newcomer', count: 4}]);
  });

  it('gives an empty year an empty top', () => {
    const kind = buildTasteKind(
      ['2020'],
      [3],
      new Map([['2020', tags({})]]),
      all,
    );
    expect(kind).toEqual({series: [], top: [[]], fresh: [[]], tags: [0]});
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

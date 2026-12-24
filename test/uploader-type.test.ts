import {describe, expect, it} from 'vitest';
import {createSignatureScan} from '../src/core/signature-tags';
import {
  buildUploaderType,
  dotRadius,
  hasRareCharacter,
  sampleDots,
  spreadCircles,
  typeAt,
  uploaderTypeSample,
} from '../src/core/uploader-type';
import {
  UPLOADER_TYPE_ORIGINAL_SAMPLE,
  UPLOADER_TYPE_SAMPLE,
} from '../src/core/uploader-type-sample';
import type {PostRecord} from '../src/types';

let nextId = 1;
/** `n` rows of `chr`, `cpy` and `art`. */
function rowsOf(n: number, chr: string, cpy: string, art = ''): PostRecord[] {
  return Array.from(
    {length: n},
    () =>
      ({
        id: nextId++,
        uploader_id: 1,
        no: 0,
        created_at: '2024-05-01T10:00:00.000-04:00',
        score: 0,
        rating: 'g',
        tag_count_general: 20,
        chr,
        cpy,
        art,
      }) as PostRecord,
  );
}

function scan(...lists: PostRecord[][]) {
  const s = createSignatureScan();
  lists.flat().forEach(r => s.add(r));
  return s.result();
}

const sampleOf = (rows: ReturnType<typeof scan>) =>
  uploaderTypeSample(rows, true);

const build = (
  rows: ReturnType<typeof scan>,
  sizes: Record<string, number> = {},
) => buildUploaderType(rows, sampleOf(rows), new Map(Object.entries(sizes)))!;

describe('the sample', () => {
  it('holds 120 uploaders of 1,000 uploads or more, and shares', () => {
    expect(UPLOADER_TYPE_SAMPLE).toHaveLength(120);
    for (const [uploads, focus, rare, , original] of UPLOADER_TYPE_SAMPLE) {
      expect(uploads).toBeGreaterThanOrEqual(1000);
      for (const share of [focus, rare, original]) {
        expect(share >= 0 && share <= 1).toBe(true);
      }
    }
  });

  it('holds those of them with enough original works, by their artists', () => {
    expect(UPLOADER_TYPE_ORIGINAL_SAMPLE.length).toBeGreaterThanOrEqual(60);
    expect(UPLOADER_TYPE_ORIGINAL_SAMPLE.length).toBeLessThan(120);
    const sizes = new Set(UPLOADER_TYPE_SAMPLE.map(p => p[0]));
    for (const [uploads, focus, rare] of UPLOADER_TYPE_ORIGINAL_SAMPLE) {
      expect(sizes.has(uploads)).toBe(true);
      expect(focus > 0 && focus <= 1 && rare >= 0 && rare <= 1).toBe(true);
    }
  });

  it.each(['works', 'original'] as const)(
    'is cut near its middle by both lines (%s)',
    plane => {
      const dots = sampleDots(plane);
      const half = dots.length / 2;
      const right = dots.filter(d => d.x > 0.5).length;
      const above = dots.filter(d => d.y > 0.5).length;
      expect(Math.abs(right - half)).toBeLessThanOrEqual(6);
      expect(Math.abs(above - half)).toBeLessThanOrEqual(6);
    },
  );

  it('names a Danbooru user level for each', () => {
    const levels = new Set(UPLOADER_TYPE_SAMPLE.map(p => p[3]));
    expect([...levels].sort()).toEqual([
      'Approver',
      'Builder',
      'Contributor',
      'Gold',
      'Member',
      'Moderator',
      'Platinum',
    ]);
    for (const row of UPLOADER_TYPE_ORIGINAL_SAMPLE) {
      expect(levels.has(row[3])).toBe(true);
    }
  });

  it('sizes a dot by its rank, with a largest size', () => {
    expect(dotRadius(1)).toBe(3);
    expect(dotRadius(300_000)).toBe(12);
    expect(dotRadius(20_000)).toBeGreaterThan(dotRadius(3_000));
  });
});

describe('a rare character', () => {
  const posts = new Map([
    ['famous_(work)', 5000],
    ['famous_(swimsuit)_(work)', 40],
    ['rare', 12],
    ['rare_(coat)', 3],
    ['edge', 100],
  ]);
  const rare = (...tags: string[]) =>
    hasRareCharacter(tags, t => posts.get(t)!);

  it('has fewer than 100 posts', () => {
    expect(rare('rare')).toBe(true);
    expect(rare('edge')).toBe(false);
    expect(rare('famous_(work)', 'rare')).toBe(true);
    expect(rare()).toBe(false);
  });

  it('is not the costume of a character with many', () => {
    expect(rare('famous_(work)', 'famous_(swimsuit)_(work)')).toBe(false);
    expect(rare('rare', 'rare_(coat)')).toBe(true);
  });
});

describe('the uploads looked at', () => {
  it('are all of a small account and 1,000 spread over a large one', () => {
    expect(sampleOf(scan(rowsOf(300, 'a', 'w'))).works.picked.size).toBe(300);
    const picked = [...sampleOf(scan(rowsOf(5000, 'a', 'w'))).works.picked];
    expect(picked).toHaveLength(1000);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(4995);
  });

  it('are two kinds: the original works, and the others', () => {
    const rows = scan(
      rowsOf(150, 'a', 'w'),
      rowsOf(120, '', 'original', 'x'),
      rowsOf(5, 'a', 'original w', 'x'),
    );
    const sample = sampleOf(rows);
    expect(sample.works.all).toHaveLength(150);
    expect(sample.original!.all).toHaveLength(125);
    expect(sample.original!.picked.size).toBe(125);
    // Without the artist tags there is nothing to read the original works by.
    expect(uploaderTypeSample(rows, false).original).toBeNull();
  });

  it('ask no count for a tag the account alone makes common', () => {
    const rows = scan(rowsOf(100, 'mine', 'w'), rowsOf(99, 'few', 'w'));
    expect(sampleOf(rows).unsized).toEqual(['few']);
  });

  it("ask the works' characters and the original works' artists", () => {
    const rows = scan(
      rowsOf(99, 'few', 'w', 'works_artist'),
      rowsOf(50, 'oc', 'original', 'large'),
      rowsOf(49, '', 'original', 'small'),
      rowsOf(3, '', 'original', 'banned_artist'),
    );
    expect(sampleOf(rows).unsized.sort()).toEqual(['few', 'small']);
    expect(uploaderTypeSample(rows, false).unsized).toEqual(['few']);
  });
});

describe('the type', () => {
  it('follows the two places', () => {
    expect(typeAt(0.2, 0.8)).toBe('Explorer');
    expect(typeAt(0.8, 0.8)).toBe('Archivist');
    expect(typeAt(0.2, 0.2)).toBe('Curator');
    expect(typeAt(0.8, 0.2)).toBe('Devotee');
  });

  it('is counted from the most uploaded copyright and the rare characters', () => {
    const rows = scan(
      rowsOf(60, 'rare', 'work'),
      rowsOf(30, 'known', 'work'),
      rowsOf(10, '', 'other'),
    );
    const data = build(rows, {rare: 80, known: 9000});
    expect(data).toMatchObject({uploads: 100, original: {share: 0}});
    expect(data.planes).toHaveLength(1);
    const [works] = data.planes;
    expect(works).toMatchObject({
      plane: 'works',
      uploads: 100,
      type: 'Archivist',
      tag: 'work',
      closeTo: null,
    });
    expect(works.focus.share).toBeCloseTo(0.9);
    // Of the uploads with a character: one without says nothing of them.
    expect(works.rare.share).toBeCloseTo(60 / 90);
    expect(works.focus.place).toBeGreaterThan(0.8);
  });

  it('places the original works apart, by their artists', () => {
    const rows = scan(
      rowsOf(100, 'known', 'work', 'elsewhere'),
      rowsOf(90, 'oc', 'original', 'much'),
      ...Array.from({length: 30}, (_, i) =>
        rowsOf(2, '', 'original', `little_${i}`),
      ),
    );
    const data = build(rows, {
      known: 9000,
      oc: 3,
      much: 5000,
      ...Object.fromEntries(
        Array.from({length: 30}, (_, i) => [`little_${i}`, 10]),
      ),
    });
    // The kind with more uploads comes first.
    expect(data.planes.map(p => p.plane)).toEqual(['original', 'works']);
    expect(data.original.share).toBeCloseTo(0.6);
    expect(data.original.place).toBeGreaterThan(0.9);
    const [original, works] = data.planes;
    expect(original).toMatchObject({
      uploads: 150,
      tag: 'much',
      type: 'Archivist',
    });
    expect(original.focus.share).toBeCloseTo(0.6);
    expect(original.rare.share).toBeCloseTo(0.4);
    // The works are counted without the original ones, characters and all.
    expect(works).toMatchObject({uploads: 100, tag: 'work', type: 'Devotee'});
    expect(works.focus.share).toBe(1);
    expect(works.rare.share).toBe(0);
  });

  it('gives a kind with under 100 uploads no plane', () => {
    const rows = scan(
      rowsOf(105, 'known', 'work'),
      rowsOf(95, '', 'original', 'x'),
    );
    const data = build(rows, {known: 9000});
    expect(data.planes.map(p => p.plane)).toEqual(['works']);
    expect(data.original.share).toBeCloseTo(0.475);
    expect(data.planes[0].focus.share).toBe(1);
  });

  it('has no plane of original works without the artist tags', () => {
    const rows = scan(rowsOf(100, 'a', 'w'), rowsOf(300, '', 'original', 'x'));
    const data = buildUploaderType(
      rows,
      uploaderTypeSample(rows, false),
      new Map(),
    )!;
    expect(data.planes.map(p => p.plane)).toEqual(['works']);
    expect(data.original.share).toBeCloseTo(0.75);
  });

  it('does not take a tag that names no artist for one', () => {
    const rows = scan(
      rowsOf(100, '', 'original', 'banned_artist'),
      rowsOf(20, '', 'original', 'someone'),
    );
    const [original] = build(rows, {someone: 3000}).planes;
    expect(original.tag).toBe('someone');
    expect(original.focus.share).toBeCloseTo(20 / 120);
    expect(original.rare.share).toBe(0);
  });

  it('does not call a tag without a count rare', () => {
    const rows = scan(
      rowsOf(100, 'renamed', 'work'),
      rowsOf(100, '', 'original', 'gone'),
    );
    expect(build(rows).planes.map(p => p.rare.share)).toEqual([0, 0]);
  });

  it('names the type across a line it is close to', () => {
    const [{focus}] = build(scan(rowsOf(100, '', 'w'))).planes;
    const n = Math.round(focus.typical * 1000);
    const [works] = build(
      scan(
        rowsOf(n, 'known', 'work'),
        ...Array.from({length: 20}, (_, i) =>
          rowsOf(Math.ceil((1000 - n) / 20), 'known', `w${i}`),
        ),
      ),
      {known: 9000},
    ).planes;
    expect([works.type, works.closeTo].sort()).toEqual(['Curator', 'Devotee']);
  });

  it('is null without a kind of 100 uploads', () => {
    for (const rows of [
      scan(),
      scan(rowsOf(60, 'a', 'w'), rowsOf(60, '', 'original', 'x')),
    ]) {
      expect(buildUploaderType(rows, sampleOf(rows), new Map())).toBeNull();
    }
  });
});

describe('spreadCircles', () => {
  const box = {left: 0, right: 100, top: 0, bottom: 100};
  const far = {cx: 900, cy: 900, r: 5};
  const gap = (a: {cx: number; cy: number}, b: {cx: number; cy: number}) =>
    Math.hypot(a.cx - b.cx, a.cy - b.cy);

  it('parts circles on one spot, and leaves those that are clear', () => {
    const circles = [
      {cx: 50, cy: 50, r: 6, box},
      {cx: 50, cy: 50, r: 4, box},
      {cx: 90, cy: 10, r: 4, box},
    ];
    const out = spreadCircles(circles, far, 10);
    expect(gap(out[0], out[1])).toBeGreaterThan(7.4);
    expect(out[2]).toEqual(circles[2]);
    expect(circles[0].cx).toBe(50);
    expect(spreadCircles(circles, far, 10)).toEqual(out);
  });

  it('moves none farther than its reach, nor out of its box', () => {
    const circles = Array.from({length: 12}, () => ({
      cx: 99,
      cy: 99,
      r: 10,
      box,
    }));
    for (const c of spreadCircles(circles, far, 10)) {
      expect(gap(c, {cx: 99, cy: 99})).toBeLessThanOrEqual(10.001);
      expect(c.cx).toBeLessThanOrEqual(100);
      expect(c.cy).toBeLessThanOrEqual(100);
    }
  });

  it("gives way to the account's dot", () => {
    const you = {cx: 50, cy: 50, r: 10};
    const [c] = spreadCircles([{cx: 52, cy: 50, r: 5, box}], you, 10);
    expect(c.cx).toBeGreaterThan(61);
    expect(c.cy).toBe(50);
  });
});

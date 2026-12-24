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
import {UPLOADER_TYPE_SAMPLE} from '../src/core/uploader-type-sample';
import type {PostRecord} from '../src/types';

let nextId = 1;
/** `n` rows of `chr` and `cpy`. */
function rowsOf(n: number, chr: string, cpy: string): PostRecord[] {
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
      }) as PostRecord,
  );
}

function scan(...lists: PostRecord[][]) {
  const s = createSignatureScan();
  lists.flat().forEach(r => s.add(r));
  return s.result();
}

const build = (
  rows: ReturnType<typeof scan>,
  sizes: Record<string, number> = {},
) =>
  buildUploaderType(
    rows,
    uploaderTypeSample(rows),
    new Map(Object.entries(sizes)),
  )!;

describe('the sample', () => {
  it('holds 120 uploaders of 1,000 uploads or more, and shares', () => {
    expect(UPLOADER_TYPE_SAMPLE).toHaveLength(120);
    for (const [uploads, focus, rare] of UPLOADER_TYPE_SAMPLE) {
      expect(uploads).toBeGreaterThanOrEqual(1000);
      expect(focus >= 0 && focus <= 1 && rare >= 0 && rare <= 1).toBe(true);
    }
  });

  it('is cut near its middle by both lines', () => {
    const dots = sampleDots();
    const right = dots.filter(d => d.x > 0.5).length;
    const above = dots.filter(d => d.y > 0.5).length;
    expect(right).toBeGreaterThanOrEqual(54);
    expect(right).toBeLessThanOrEqual(66);
    expect(above).toBeGreaterThanOrEqual(54);
    expect(above).toBeLessThanOrEqual(66);
  });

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
    expect(uploaderTypeSample(scan(rowsOf(300, 'a', 'w'))).rows.size).toBe(300);
    const picked = [...uploaderTypeSample(scan(rowsOf(5000, 'a', 'w'))).rows];
    expect(picked).toHaveLength(1000);
    expect(picked[0]).toBe(0);
    expect(picked.at(-1)).toBe(4995);
  });

  it('ask no count for a character the account alone makes common', () => {
    const rows = scan(rowsOf(100, 'mine', 'w'), rowsOf(99, 'few', 'w'));
    expect(uploaderTypeSample(rows).unsized).toEqual(['few']);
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
    expect(data).toMatchObject({
      uploads: 100,
      type: 'Archivist',
      copyright: 'work',
      closeTo: null,
    });
    expect(data.focus.share).toBeCloseTo(0.9);
    expect(data.rare.share).toBeCloseTo(0.6);
    expect(data.focus.place).toBeGreaterThan(0.8);
  });

  it('does not take original for a copyright to be focused on', () => {
    const rows = scan(rowsOf(95, '', 'original'), rowsOf(5, 'known', 'work'));
    const data = build(rows, {known: 9000});
    expect(data.copyright).toBe('work');
    expect(data.focus.share).toBeCloseTo(0.05);
    expect(data.type).toBe('Curator');
    expect(build(scan(rowsOf(9, '', 'original'))).copyright).toBeNull();
  });

  it('does not call a character without a count rare', () => {
    expect(build(scan(rowsOf(50, 'renamed', 'work'))).rare.share).toBe(0);
  });

  it('names the type across a line it is close to', () => {
    const typical = build(scan(rowsOf(1, '', 'w'))).focus.typical;
    const n = Math.round(typical * 1000);
    const data = build(
      scan(
        rowsOf(n, 'known', 'work'),
        ...Array.from({length: 20}, (_, i) =>
          rowsOf(Math.ceil((1000 - n) / 20), 'known', `w${i}`),
        ),
      ),
      {known: 9000},
    );
    expect([data.type, data.closeTo].sort()).toEqual(['Curator', 'Devotee']);
  });

  it('is null without uploads', () => {
    const rows = scan();
    expect(
      buildUploaderType(rows, uploaderTypeSample(rows), new Map()),
    ).toBeNull();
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

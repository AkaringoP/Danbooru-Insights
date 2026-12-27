import {describe, expect, it} from 'vitest';
import {createSignatureScan} from '../../../src/core/signature-tags';
import {
  buildUploaderType,
  drawDots,
  similarUploaders,
  spreadCircles,
  typeAt,
  typesNear,
  uploaderTypeSample,
  type TypeDot,
  type TypePlane,
} from '../../../src/core/uploader-type';
import {hasRareCharacter} from '../../../src/core/uploader-type-rules';
import {UPLOADER_TYPE_SAMPLE} from '../../../src/core/uploader-type-sample';
import type {PostRecord} from '../../../src/types';

const {period: YEAR} = UPLOADER_TYPE_SAMPLE;
/** The first moment outside the sample's year, a UTC day after its last. */
const AFTER = new Date(Date.parse(YEAR.to) + 86_400_000).toISOString();

let nextId = 1;
/** `n` rows of `chr`, `cpy` and `art`, uploaded in the sample's year. */
function rowsOf(n: number, chr: string, cpy: string, art = ''): PostRecord[] {
  return Array.from(
    {length: n},
    () =>
      ({
        id: nextId++,
        uploader_id: 1,
        no: 0,
        created_at: `${YEAR.to}T10:00:00.000Z`,
        score: 0,
        rating: 'g',
        tag_count_general: 20,
        chr,
        cpy,
        art,
      }) as PostRecord,
  );
}

const at = (rows: PostRecord[], created_at: string) =>
  rows.map(row => ({...row, created_at}));

function scan(...lists: PostRecord[][]) {
  const s = createSignatureScan();
  lists.flat().forEach(r => s.add(r));
  return s.result();
}

const sampleOf = (rows: ReturnType<typeof scan>) =>
  uploaderTypeSample(rows, true, 0);

const build = (
  rows: ReturnType<typeof scan>,
  sizes: Record<string, number> = {},
) => buildUploaderType(rows, sampleOf(rows), new Map(Object.entries(sizes)))!;

describe('the sample', () => {
  const {period, works, original} = UPLOADER_TYPE_SAMPLE;

  it('is of a year at most, and holds no exact upload count', () => {
    const days =
      (Date.parse(period.to) - Date.parse(period.from)) / 86_400_000 + 1;
    expect(days).toBeGreaterThan(300);
    expect(days).toBeLessThanOrEqual(365);
    expect(Object.keys(works).sort()).toEqual([
      'entries',
      'focus',
      'rare',
      'uploaders',
    ]);
    for (const plane of [works, original]) {
      expect(plane.uploaders).toBeGreaterThan(300);
      // Fewer by those who asked not to be shown.
      expect(plane.entries.length).toBeLessThanOrEqual(plane.uploaders);
      expect(plane.entries.length).toBeGreaterThan(300);
      for (const [id, uploads, focus, rare] of plane.entries) {
        expect(uploads).toBeGreaterThanOrEqual(period.minUploads);
        expect(Number.isInteger(id) && id > 0).toBe(true);
        // Two figures.
        expect(String(uploads)).toMatch(/^\d\d0*$/);
        expect(focus > 0 && focus <= 1 && rare >= 0 && rare <= 1).toBe(true);
      }
    }
  });

  it('holds the percentiles a place is looked up in', () => {
    for (const values of [
      UPLOADER_TYPE_SAMPLE.uploads,
      works.focus,
      works.rare,
      original.focus,
      original.rare,
    ]) {
      expect(values).toHaveLength(101);
      expect([...values].sort((a, b) => a - b)).toEqual(values);
    }
  });

  it.each(['works', 'original'] as const)(
    'has its dots on both sides of each line (%s)',
    plane => {
      const dots = drawDots(plane, 0);
      const right = dots.filter(d => d.x > 0.5).length;
      const above = dots.filter(d => d.y > 0.5).length;
      expect(Math.abs(right - 60)).toBeLessThanOrEqual(3);
      expect(Math.abs(above - 60)).toBeLessThanOrEqual(3);
    },
  );

  it('draws each uploader once, and leaves out the account itself', () => {
    const ids = drawDots('works', 0, () => 0.5).map(d => d.id);
    expect(new Set(ids).size).toBe(120);
    for (const random of [() => 0, () => 0.999999, Math.random]) {
      const others = drawDots('works', ids[3], random).map(d => d.id);
      expect(new Set(others).size).toBe(120);
      expect(others).not.toContain(ids[3]);
    }
  });

  it('draws others the next time, and everybody at some time', () => {
    const drawn = new Set<number>();
    for (let i = 0; i < 400; i++) {
      for (const dot of drawDots('original', 0)) drawn.add(dot.id);
    }
    // 1 in 3 each time.
    expect(drawn.size).toBe(original.entries.length);
  });

  it('draws the quarters in the proportion they have among all', () => {
    const {entries, focus, rare} = works;
    const all = entries.filter(e => e[2] > focus[50] && e[3] > rare[50]);
    const drawn = drawDots('works', 0).filter(d => d.type === 'Archivist');
    expect(
      Math.abs(drawn.length / 120 - all.length / entries.length),
    ).toBeLessThan(0.02);
  });

  it('names a Danbooru user level for each', () => {
    const levels = new Set(
      [...works.entries, ...original.entries].map(p => p[4]),
    );
    for (const level of levels) {
      expect([
        'Superadmin',
        'Admin',
        'Moderator',
        'Approver',
        'Contributor',
        'Builder',
        'Platinum',
        'Gold',
        'Member',
      ]).toContain(level);
    }
    expect(levels.size).toBeGreaterThan(4);
  });

  it('sizes a dot by its rank, from 3 px to 12', () => {
    const dots = drawDots('works', 0, () => 0.5);
    const radii = dots.map(d => d.r);
    expect([...radii].sort((a, b) => b - a)).toEqual(radii);
    expect(radii[0]).toBeGreaterThan(10);
    expect(radii[0]).toBeLessThanOrEqual(12);
    expect(radii.at(-1)).toBeGreaterThanOrEqual(3);
    expect(radii.at(-1)).toBeLessThan(4);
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
    hasRareCharacter(tags, t => posts.get(t)! < 100);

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
    // Over all of them: each fifth of the uploads holds about a fifth.
    for (let fifth = 0; fifth < 5; fifth++) {
      const inIt = picked.filter(row => Math.floor(row / 1000) === fifth);
      expect(inIt.length).toBeGreaterThan(150);
      expect(inIt.length).toBeLessThan(250);
    }
  });

  it('stay the same ones as uploads are added', () => {
    const before = rowsOf(5000, 'a', 'w');
    const idsOf = (rows: ReturnType<typeof rowsOf>) => {
      const scanned = scan(rows);
      return [...sampleOf(scanned).works.picked].map(
        row => scanned.postIds[row],
      );
    };
    const first = new Set(idsOf(before));
    const later = idsOf([...before, ...rowsOf(10, 'a', 'w')]);
    expect(later.filter(id => first.has(id)).length).toBeGreaterThanOrEqual(
      990,
    );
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
    expect(uploaderTypeSample(rows, false, 0).original).toBeNull();
  });

  it('ask no count for a tag the account alone makes common', () => {
    const rows = scan(rowsOf(100, 'mine', 'w'), rowsOf(99, 'few', 'w'));
    expect(sampleOf(rows).unsized).toEqual(['few']);
  });

  it("ask the works' characters and the original works' artists", () => {
    const rows = scan(
      rowsOf(99, 'few', 'w', 'works_artist'),
      rowsOf(1, 'one', 'w', 'works_artist'),
      rowsOf(50, 'oc', 'original', 'large'),
      rowsOf(49, '', 'original', 'small'),
      rowsOf(3, '', 'original', 'banned_artist'),
    );
    expect(sampleOf(rows).unsized.sort()).toEqual(['few', 'one', 'small']);
    expect(uploaderTypeSample(rows, false, 0).unsized.sort()).toEqual([
      'few',
      'one',
    ]);
  });

  it('ask nothing for a kind too small for a plane', () => {
    const rows = scan(
      rowsOf(340, 'mine', 'w'),
      rowsOf(60, '', 'original', 'small'),
    );
    expect(sampleOf(rows).unsized).toEqual([]);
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
    expect(data).toMatchObject({uploads: 100});
    expect(data.planes).toHaveLength(1);
    const [works] = data.planes;
    expect(works).toMatchObject({
      plane: 'works',
      uploads: 100,
      type: 'Archivist',
      tag: 'work',
      near: ['Archivist'],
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
    expect(data.uploads).toBe(250);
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
    expect(data).toMatchObject({uploads: 200, planes: [{uploads: 105}]});
    expect(data.planes[0].focus.share).toBe(1);
  });

  it('has no plane of original works without the artist tags', () => {
    const rows = scan(rowsOf(100, 'a', 'w'), rowsOf(300, '', 'original', 'x'));
    const data = buildUploaderType(
      rows,
      uploaderTypeSample(rows, false, 0),
      new Map(),
    )!;
    expect(data.planes.map(p => p.plane)).toEqual(['works']);
    expect(data).toMatchObject({uploads: 400, planes: [{uploads: 100}]});
    // 300 original works would have a plane: not read yet, not too few.
    expect(data.unread).toBe(true);
  });

  it('tells original works that cannot be read yet from too few uploads', () => {
    const type = (rows: ReturnType<typeof scan>, withArtists: boolean) =>
      buildUploaderType(
        rows,
        uploaderTypeSample(rows, withArtists, 0),
        new Map(),
      );
    // 60 franchise works and 3,000 original ones, their artists not stored.
    const many = scan(rowsOf(60, 'a', 'w'), rowsOf(3000, '', 'original', 'x'));
    expect(type(many, false)).toMatchObject({planes: [], unread: true});
    // Read, they have their plane.
    const read = type(many, true);
    expect(read.planes.map(p => p.plane)).toEqual(['original']);
    expect(read.unread).toBeUndefined();
    // Under 100 of them would have no plane either way: too few.
    const few = scan(rowsOf(60, 'a', 'w'), rowsOf(99, '', 'original', 'x'));
    expect(type(few, false)).toEqual({
      period: 'all',
      uploads: 159,
      planes: [],
    });
    // Deleted ones do not count towards the 100.
    const gone = scan(
      rowsOf(60, 'a', 'w'),
      rowsOf(150, '', 'original', 'x').map(row => ({...row, is_deleted: true})),
    );
    expect(type(gone, false)).toEqual({
      period: 'all',
      uploads: 60,
      planes: [],
    });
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

  it('does not call a tag with a count of 0 (renamed since) rare', () => {
    const rows = scan(
      rowsOf(100, 'renamed', 'work'),
      rowsOf(100, '', 'original', 'gone'),
    );
    expect(
      build(rows, {renamed: 0, gone: 0}).planes.map(p => p.rare.share),
    ).toEqual([0, 0]);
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
    expect(works.near).toEqual(['Curator', 'Devotee']);
    expect(works.near).toContain(works.type);
  });

  it('is near two types by a line, and all four in the middle', () => {
    expect(typesNear(0.2, 0.8)).toEqual(['Explorer']);
    expect(typesNear(0.55, 0.8)).toEqual(['Explorer', 'Archivist']);
    expect(typesNear(0.45, 0.2)).toEqual(['Curator', 'Devotee']);
    expect(typesNear(0.2, 0.55)).toEqual(['Explorer', 'Curator']);
    expect(typesNear(0.8, 0.45)).toEqual(['Archivist', 'Devotee']);
    expect(typesNear(0.55, 0.45)).toEqual([
      'Explorer',
      'Archivist',
      'Curator',
      'Devotee',
    ]);
    // 8 points off the middle is a side.
    expect(typesNear(0.59, 0.41)).toEqual(['Devotee']);
  });

  it('has no plane without a kind of 100 uploads', () => {
    for (const rows of [
      scan(),
      scan(rowsOf(60, 'a', 'w'), rowsOf(60, '', 'original', 'x')),
    ]) {
      expect(build(rows).planes).toEqual([]);
    }
  });

  it('leaves the deleted and the banned uploads out, as the archive does', () => {
    const gone = (rows: PostRecord[], field: 'is_deleted' | 'is_banned') =>
      rows.map(row => ({...row, [field]: true}));
    const rows = scan(
      rowsOf(150, 'known', 'work'),
      gone(rowsOf(200, 'few', 'other'), 'is_deleted'),
      gone(rowsOf(50, 'few', 'other'), 'is_banned'),
      gone(rowsOf(120, '', 'original', 'x'), 'is_deleted'),
    );
    const data = build(rows, {known: 9000, few: 3});
    // The 150 left are all of one copyright, none with a rare character,
    // and the original works left are too few for a plane.
    expect(data).toMatchObject({uploads: 150, planes: [{uploads: 150}]});
    expect(data.planes[0]).toMatchObject({
      plane: 'works',
      tag: 'work',
      focus: {share: 1},
      rare: {share: 0},
    });
    // Nothing is asked for the tags of the uploads left out.
    expect(sampleOf(rows).unsized).toEqual([]);
  });

  it('still knows a tag is not rare by the uploads left out', () => {
    // A tag's post count keeps its deleted posts: 100 of the account's own,
    // deleted or not, are 100 posts on Danbooru.
    const rows = scan(
      rowsOf(100, 'mine', 'w'),
      rowsOf(100, 'mine', 'w').map(row => ({...row, is_deleted: true})),
    );
    expect(sampleOf(rows).unsized).toEqual([]);
    expect(build(rows).planes[0].rare.share).toBe(0);
  });
});

describe('the uploads an account is placed by', () => {
  it("are those of the sample's year, its days being UTC ones", () => {
    const rows = scan(
      rowsOf(100, 'known', 'now'),
      // The year's first and last moments, as a zone writes them.
      at(rowsOf(10, 'known', 'now'), `${YEAR.from}T09:00:00.000+09:00`),
      at(rowsOf(10, 'known', 'now'), `${YEAR.to}T18:59:59.999-05:00`),
      // The moments beside them, and the years before.
      at(rowsOf(300, 'few', 'before'), `${YEAR.from}T08:59:59.999+09:00`),
      at(rowsOf(300, 'few', 'before'), AFTER),
      at(rowsOf(300, '', 'original', 'x'), '2019-05-01T10:00:00.000-04:00'),
    );
    const data = build(rows, {known: 9000, few: 3});
    expect(data).toMatchObject({period: 'year', uploads: 120});
    expect(data.planes).toHaveLength(1);
    expect(data.planes[0]).toMatchObject({
      plane: 'works',
      uploads: 120,
      tag: 'now',
      focus: {share: 1},
      rare: {share: 0},
    });
    // Nothing is asked for the tags of the other years.
    expect(sampleOf(rows).unsized).toEqual([]);
  });

  it('are all of them when that year has too few of either kind', () => {
    const rows = scan(
      rowsOf(99, 'known', 'now'),
      rowsOf(99, '', 'original', 'x'),
      at(rowsOf(301, 'known', 'before'), '2019-05-01T10:00:00.000-04:00'),
    );
    const data = build(rows, {known: 9000, x: 9000});
    expect(data).toMatchObject({period: 'all', uploads: 499});
    expect(data.planes.map(p => [p.plane, p.uploads, p.tag])).toEqual([
      ['works', 400, 'before'],
    ]);
  });

  it('are never of two periods, one a plane', () => {
    const rows = scan(
      rowsOf(100, 'known', 'now'),
      rowsOf(99, '', 'original', 'x'),
      at(rowsOf(500, '', 'original', 'x'), '2019-05-01T10:00:00.000-04:00'),
    );
    const data = build(rows, {known: 9000});
    expect(data).toMatchObject({period: 'year', uploads: 199});
    expect(data.planes.map(p => p.plane)).toEqual(['works']);
  });

  it('put an account of the sample where its dot is on the other charts', () => {
    const dot = drawDots('works', 0, () => 0.5)[40];
    const {id: own, focusShare, rareShare} = dot;
    const rows = scan(
      rowsOf(150, 'few', 'work'),
      ...['l1', 'l2', 'l3'].map(name => rowsOf(40, '', 'original', name)),
    );
    const sample = uploaderTypeSample(rows, true, own);
    const onOriginal = UPLOADER_TYPE_SAMPLE.original.entries.some(
      ([id]) => id === own,
    );
    // Its measures are known: only a plane it is not on asks for counts.
    expect(sample.unsized).toEqual(onOriginal ? [] : ['l1', 'l2', 'l3']);
    const works = buildUploaderType(rows, sample, new Map()).planes.find(
      p => p.plane === 'works',
    )!;
    expect(works.focus).toMatchObject({share: focusShare, place: dot.x});
    expect(works.rare).toMatchObject({share: rareShare, place: dot.y});
    expect(works).toMatchObject({type: dot.type, tag: 'work', uploads: 150});
  });

  it('are counted for an account of the sample placed by all of them', () => {
    const [own] = UPLOADER_TYPE_SAMPLE.works.entries[40];
    const rows = scan(
      at(rowsOf(150, 'known', 'work'), '2019-05-01T10:00:00.000-04:00'),
    );
    const sample = uploaderTypeSample(rows, true, own);
    const data = buildUploaderType(rows, sample, new Map());
    expect(data.planes[0].focus.share).toBe(1);
  });

  it('make most of the similar uploaders similar to each other', () => {
    const near = (dot: TypeDot) =>
      similarUploaders(
        {
          plane: 'works',
          type: dot.type,
          focus: {place: dot.x},
          rare: {place: dot.y},
        } as TypePlane,
        dot.id,
      );
    const pairs = drawDots('works', 0, () => 0.5)
      .slice(0, 60)
      .flatMap(dot => near(dot).map(other => [dot, other]));
    const mutual = pairs.filter(([dot, other]) =>
      near(other).some(d => d.id === dot.id),
    );
    expect(pairs.length).toBeGreaterThan(120);
    expect(mutual.length / pairs.length).toBeGreaterThan(0.6);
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

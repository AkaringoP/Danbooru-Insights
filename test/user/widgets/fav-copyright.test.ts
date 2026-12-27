import {describe, expect, it} from 'vitest';

import {
  buildFavCopyItems,
  favCopyPoolIncomplete,
  type FavCopyPool,
} from '../../../src/core/fav-copyright';

const pool = (
  total: number | null,
  counts: Array<[string, number, number | null]>,
): FavCopyPool => ({
  total,
  candidates: counts.map(([tagName, frequency, count]) => ({
    tagName,
    frequency,
    count,
  })),
});

describe('buildFavCopyItems', () => {
  it('ranks by exact count and adds Others from the total', () => {
    const items = buildFavCopyItems(
      pool(1000, [
        ['touhou', 0.3, 200],
        ['fate', 0.2, 300],
      ]),
    );
    expect(items.map(i => [i.name, i.count, i.isOther])).toEqual([
      ['fate', 300, false],
      ['touhou', 200, false],
      ['Others', 500, true],
    ]);
    expect(items.some(i => i.estimated || i.unknown)).toBe(false);
  });

  it('estimates a missing count from the sample and ranks it by that', () => {
    const items = buildFavCopyItems(
      pool(1000, [
        ['fate', 0.3, 250],
        ['touhou', 0.35, null],
      ]),
    );
    expect(items[0]).toMatchObject({tagName: 'touhou', count: 350});
    expect(items[0].estimated).toBe(true);
    expect(items[2]).toMatchObject({isOther: true, count: 400});
  });

  it('without the total: missing counts unknown, ranked last, no Others', () => {
    const items = buildFavCopyItems(
      pool(null, [
        ['touhou', 0.5, null],
        ['fate', 0.2, 30],
      ]),
    );
    expect(items.map(i => [i.tagName, i.unknown ?? false])).toEqual([
      ['fate', false],
      ['touhou', true],
    ]);
  });

  it('keeps ten slices', () => {
    const many = Array.from(
      {length: 15},
      (_, i) => [`t${i}`, 0.01, 100 - i] as [string, number, number],
    );
    const items = buildFavCopyItems(pool(5000, many));
    expect(items.filter(i => !i.isOther)).toHaveLength(10);
    expect(items.at(-1)).toMatchObject({isOther: true, count: 5000 - 955});
  });
});

describe('favCopyPoolIncomplete', () => {
  it('is true while the total or a count is missing', () => {
    expect(favCopyPoolIncomplete(pool(10, [['a', 0.1, 1]]))).toBe(false);
    expect(favCopyPoolIncomplete(pool(null, [['a', 0.1, 1]]))).toBe(true);
    expect(favCopyPoolIncomplete(pool(10, [['a', 0.1, null]]))).toBe(true);
  });
});

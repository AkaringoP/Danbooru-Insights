import {describe, expect, it} from 'vitest';
import {cardBadges} from '../../../src/core/signature-badges';

const tiersOf = (uploads: number, characters?: number) =>
  cardBadges({uploads, posts: 9_999, characters}).map(b =>
    'tier' in b ? `${b.kind} ${b.tier}` : b.kind,
  );

describe('cardBadges', () => {
  it('climb with the uploads of the signature character', () => {
    expect(tiersOf(499)).toEqual([]);
    const from = [500, 1000, 2000, 3000, 5000, 7000, 10_000];
    const names = [
      'bronze',
      'silver',
      'gold',
      'platinum',
      'emerald',
      'diamond',
      'master',
    ];
    from.forEach((uploads, i) => {
      expect(tiersOf(uploads)).toEqual([`uploads ${names[i]}`]);
      if (i) expect(tiersOf(uploads - 1)).toEqual([`uploads ${names[i - 1]}`]);
    });
  });

  it('climb with the signature characters, one for a hundred uploads', () => {
    expect(tiersOf(100, 4)).toEqual([]);
    expect(tiersOf(100, 5)).toEqual(['characters bronze']);
    expect(tiersOf(100, 34)).toEqual(['characters platinum']);
    expect(tiersOf(100, 100)).toEqual(['characters master']);
    // Not known (a user not synced, above the sample).
    expect(tiersOf(100, undefined)).toEqual([]);
  });

  it('name a major character by its posts, not its uploads', () => {
    const kinds = (posts: number) =>
      cardBadges({uploads: 1000, posts}).map(b => b.kind);
    expect(kinds(9_999)).toEqual(['uploads']);
    expect(kinds(10_000)).toEqual(['major', 'uploads']);
  });

  it('call a major character self-made from half of its posts', () => {
    const major = (uploads: number, posts: number) =>
      cardBadges({uploads, posts}).find(b => b.kind === 'major');
    expect(major(4_999, 10_000)).toEqual({kind: 'major', selfMade: false});
    expect(major(5_000, 10_000)).toEqual({kind: 'major', selfMade: true});
    expect(major(5_478, 10_957)).toEqual({kind: 'major', selfMade: false});
    expect(major(7_424, 10_957)).toEqual({kind: 'major', selfMade: true});
    // Not a major character: nothing, whatever the share.
    expect(major(9_000, 9_999)).toBeUndefined();
  });

  it('give the original badge from 1,000 uploads that are a quarter', () => {
    const kinds = (uploads: number, total: number) =>
      cardBadges(undefined, {uploads, total}).map(b => b.kind);
    expect(kinds(999, 999)).toEqual([]);
    expect(kinds(1_000, 4_000)).toEqual(['original']);
    expect(kinds(1_000, 4_001)).toEqual([]);
    expect(kinds(94_660, 293_026)).toEqual(['original']);
    // Beside a signature character's: after Major, before the tiers.
    expect(
      cardBadges(
        {uploads: 1_000, posts: 10_000, characters: 5},
        {uploads: 2_000, total: 5_000},
      ).map(b => b.kind),
    ).toEqual(['major', 'original', 'uploads', 'characters']);
  });

  it('say what the tier takes and the one above', () => {
    expect(
      cardBadges({uploads: 17_964, posts: 104_993, characters: 17}),
    ).toEqual([
      {kind: 'major', selfMade: false},
      {
        kind: 'uploads',
        tier: 'master',
        count: 17_964,
        from: 10_000,
        next: null,
      },
      {
        kind: 'characters',
        tier: 'silver',
        count: 17,
        from: 10,
        next: {tier: 'gold', from: 20},
      },
    ]);
  });
});

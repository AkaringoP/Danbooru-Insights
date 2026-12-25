import {describe, expect, it} from 'vitest';
import {signatureBadges} from '../src/core/signature-badges';

const tiersOf = (uploads: number, characters?: number) =>
  signatureBadges({uploads, posts: 9_999, characters}).map(b =>
    b.kind === 'major' ? 'major' : `${b.kind} ${b.tier}`,
  );

describe('signatureBadges', () => {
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
      signatureBadges({uploads: 1000, posts}).map(b => b.kind);
    expect(kinds(9_999)).toEqual(['uploads']);
    expect(kinds(10_000)).toEqual(['major', 'uploads']);
  });

  it('say what the tier takes and the one above', () => {
    expect(
      signatureBadges({uploads: 17_964, posts: 104_993, characters: 17}),
    ).toEqual([
      {kind: 'major'},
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

import {describe, expect, it} from 'vitest';
import {
  allRatings,
  isAllRatings,
  nextRatingSelection,
  ratingTerm,
} from '../../../src/apps/user-widgets/shared/ratings';
import type {RatingSelection} from '../../../src/apps/user-widgets/shared/ratings';

const on = (sel: RatingSelection) =>
  (['g', 's', 'q', 'e'] as const).filter(k => sel[k]).join('');

describe('ratingTerm', () => {
  it('is the search of the ratings shown, nothing while all are', () => {
    expect(ratingTerm(allRatings())).toBe('');
    expect(ratingTerm({g: true, s: false, q: true, e: false})).toBe(
      'rating:g,q',
    );
  });
});

describe('nextRatingSelection', () => {
  it('keeps the clicked rating alone when all four are on', () => {
    expect(on(nextRatingSelection(allRatings(), 'q'))).toBe('q');
  });

  it('adds and drops ratings after that', () => {
    let sel = nextRatingSelection(allRatings(), 'g');
    sel = nextRatingSelection(sel, 'e');
    expect(on(sel)).toBe('ge');
    sel = nextRatingSelection(sel, 'g');
    expect(on(sel)).toBe('e');
  });

  it('turns all four on when the last one goes off', () => {
    const sel = nextRatingSelection(
      nextRatingSelection(allRatings(), 's'),
      's',
    );
    expect(isAllRatings(sel)).toBe(true);
  });

  it('reaches all four on by adding them one by one', () => {
    let sel = nextRatingSelection(allRatings(), 'g');
    for (const k of ['s', 'q', 'e'] as const) sel = nextRatingSelection(sel, k);
    expect(isAllRatings(sel)).toBe(true);
    // …and a click then keeps that one alone again.
    expect(on(nextRatingSelection(sel, 's'))).toBe('s');
  });

  it('does not change the selection it is given', () => {
    const sel = allRatings();
    nextRatingSelection(sel, 'g');
    expect(isAllRatings(sel)).toBe(true);
  });
});

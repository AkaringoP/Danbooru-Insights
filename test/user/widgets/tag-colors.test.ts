/** The tag colours the dashboard's charts share. */
import {describe, expect, it} from 'vitest';
import {processSlices} from '../../../src/apps/user-widgets/pie-render';
import {yearSegments} from '../../../src/apps/user-widgets/taste-timeline-render';
import {
  createTagColors,
  TAG_COLORS,
} from '../../../src/apps/user-widgets/shared/tag-colors';

const names = (n: number, prefix = 't') =>
  Array.from({length: n}, (_, i) => `${prefix}${i}`);

describe('createTagColors', () => {
  it('gives the colours out in their order', () => {
    expect(createTagColors()('copyright', ['a', 'b'])).toEqual([
      TAG_COLORS[0],
      TAG_COLORS[1],
    ]);
  });

  it('keeps a colour in another chart, whatever its place there', () => {
    const colors = createTagColors();
    const [a, b, c] = colors('copyright', ['a', 'b', 'c']);
    expect(colors('copyright', ['c', 'new', 'a'])).toEqual([
      c,
      TAG_COLORS[3],
      a,
    ]);
    expect(colors('copyright', ['b'])).toEqual([b]);
  });

  it('keeps the kinds apart', () => {
    const colors = createTagColors();
    colors('copyright', ['a', 'b']);
    expect(colors('character', ['x'])).toEqual([TAG_COLORS[0]]);
  });

  it('repeats no colour in a chart once all are given out', () => {
    const colors = createTagColors();
    colors('copyright', names(TAG_COLORS.length));
    const later = colors('copyright', ['t3', ...names(8, 'late'), 't0']);
    expect(new Set(later).size).toBe(later.length);
  });

  it('still colours a chart of more tags than colours', () => {
    const many = createTagColors()('artist', names(TAG_COLORS.length + 3));
    expect(many.every(c => TAG_COLORS.includes(c as never))).toBe(true);
  });
});

describe('a tag in more than one chart', () => {
  const slice = (tagName: string, count: number) => ({
    name: tagName,
    tagName,
    count,
    frequency: 0,
    isOther: false,
  });

  it('has the colour of its slice in the other pie and in the timeline', () => {
    const colors = createTagColors();
    const pie = processSlices(
      [slice('touhou', 9), slice('fate_(series)', 5), slice('vocaloid', 2)],
      'copyright',
      colors,
    );
    const favorites = processSlices(
      [slice('vocaloid', 8), slice('touhou', 3)],
      'fav_copyright',
      colors,
    );
    expect(favorites.map(s => s.color)).toEqual([pie[2].color, pie[0].color]);

    const kind = {
      series: [{tag: 'fate_(series)', counts: [4]}],
      top: [[]],
      rising: [[]],
      tags: [1],
    };
    const drawn = colors('copyright', ['fate_(series)']);
    expect(yearSegments(kind, 10, 0, drawn)[0].color).toBe(pie[1].color);
  });
});

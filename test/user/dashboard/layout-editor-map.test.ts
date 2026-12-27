// @vitest-environment jsdom
/**
 * The layout editor's map: rows as the dashboard arranges its widgets,
 * blocks in proportion, the active mark.
 */
import {describe, expect, it} from 'vitest';
import {
  drawLayoutMap,
  type MapEntry,
  mapRows,
  markLayoutMap,
} from '../../../src/ui/layout-editor-map';

const entry = (id: string, width: 'full' | 'half', height = 100): MapEntry => ({
  id,
  title: id,
  icon: '•',
  width,
  height,
});

describe('mapRows', () => {
  const ids = (entries: MapEntry[]) =>
    mapRows(entries).map(row => row.map(e => e.id));

  it('pairs consecutive halves and gives a full widget its own row', () => {
    expect(
      ids([
        entry('a', 'full'),
        entry('b', 'half'),
        entry('c', 'half'),
        entry('d', 'full'),
      ]),
    ).toEqual([['a'], ['b', 'c'], ['d']]);
  });

  it('leaves a half without a partner alone in its row', () => {
    expect(
      ids([entry('a', 'half'), entry('b', 'full'), entry('c', 'half')]),
    ).toEqual([['a'], ['b'], ['c']]);
  });

  it('starts a new row after two halves', () => {
    expect(
      ids([entry('a', 'half'), entry('b', 'half'), entry('c', 'half')]),
    ).toEqual([['a', 'b'], ['c']]);
  });
});

describe('drawLayoutMap', () => {
  it('draws each row as tall as its taller widget, to scale', () => {
    const box = document.createElement('div');
    drawLayoutMap(
      box,
      [
        entry('a', 'full', 920),
        entry('b', 'half', 100),
        entry('c', 'half', 460),
      ],
      184,
      'c',
    );
    const blocks = Array.from(
      box.querySelectorAll<HTMLElement>('.di-layout-map-block'),
    );
    expect(blocks.map(b => b.style.height)).toEqual(['184px', '92px', '92px']);
    expect(
      blocks
        .filter(b => b.classList.contains('di-layout-map-block--active'))
        .map(b => b.dataset.id),
    ).toEqual(['c']);
  });

  it('keeps a short widget visible', () => {
    const box = document.createElement('div');
    drawLayoutMap(box, [entry('a', 'full', 10)], 184, null);
    expect(
      box.querySelector<HTMLElement>('.di-layout-map-block')!.style.height,
    ).toBe('14px');
  });

  it('shows the picture behind the icon, with no text alternative', () => {
    const box = document.createElement('div');
    drawLayoutMap(
      box,
      [{...entry('a', 'full'), picture: 'data:image/webp;base64,AAAA'}],
      184,
      null,
    );
    const img = box.querySelector('img')!;
    expect(img.getAttribute('alt')).toBe('');
    expect(img.getAttribute('src')).toBe('data:image/webp;base64,AAAA');
  });

  it('moves the mark', () => {
    const box = document.createElement('div');
    drawLayoutMap(box, [entry('a', 'full'), entry('b', 'full')], 184, 'a');
    markLayoutMap(box, 'b');
    expect(
      Array.from(
        box.querySelectorAll<HTMLElement>('.di-layout-map-block--active'),
      ).map(b => b.dataset.id),
    ).toEqual(['b']);
    markLayoutMap(box, null);
    expect(box.querySelector('.di-layout-map-block--active')).toBeNull();
  });
});

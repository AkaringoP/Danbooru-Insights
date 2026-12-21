// @vitest-environment jsdom

import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {SEASONS, type SeasonId} from '../src/core/seasons';
import {
  applySeasonalBackdrop,
  seasonBandUrl,
} from '../src/ui/seasonal-backdrop';

const season = (id: SeasonId) => SEASONS.find(s => s.id === id)!;

function mountWindows(): void {
  document.body.innerHTML = `
    <div id="danbooru-grass-modal-overlay">
      <div id="danbooru-grass-modal-window">
        <div id="danbooru-grass-modal-content"></div>
      </div>
    </div>
    <div id="tag-analytics-modal">
      <div id="tag-analytics-window"><div id="tag-analytics-content"></div></div>
    </div>`;
}

const win = (id: string) => document.getElementById(id)!;
const lanes = (id: string) =>
  win(id).querySelectorAll(':scope > .di-season-fall .di-season-lane');

describe('applySeasonalBackdrop', () => {
  beforeEach(mountWindows);
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('marks both windows and sets the season colour of the theme', () => {
    applySeasonalBackdrop(season('christmas'), 'dark');
    for (const id of ['danbooru-grass-modal-window', 'tag-analytics-window']) {
      expect(win(id).dataset.diSeason).toBe('christmas');
      expect(win(id).style.getPropertyValue('--di-season-bg')).toBe('#0f211a');
      expect(win(id).style.getPropertyValue('--di-season-art')).toMatch(
        /^url\("data:image\/svg\+xml,/,
      );
      expect(lanes(id)).toHaveLength(26);
    }
    applySeasonalBackdrop(season('christmas'), 'light');
    expect(
      win('tag-analytics-window').style.getPropertyValue('--di-season-bg'),
    ).toBe('#f1f6f2');
  });

  it('keeps one falling layer when applied again', () => {
    applySeasonalBackdrop(season('sakura'), 'light');
    applySeasonalBackdrop(season('sakura'), 'light');
    const w = win('danbooru-grass-modal-window');
    expect(w.querySelectorAll('.di-season-fall')).toHaveLength(1);
    expect(w.firstElementChild?.classList.contains('di-season-fall')).toBe(
      true,
    );
    expect(lanes('danbooru-grass-modal-window')).toHaveLength(18);
  });

  it('has no falling layer for a season that has no pieces in the theme', () => {
    applySeasonalBackdrop(season('fireworks'), 'light');
    expect(win('danbooru-grass-modal-window').dataset.diSeason).toBe(
      'fireworks',
    );
    expect(document.querySelector('.di-season-fall')).toBeNull();
  });

  it('takes everything off with no season', () => {
    applySeasonalBackdrop(season('halloween'), 'dark');
    applySeasonalBackdrop(null, 'dark');
    for (const id of ['danbooru-grass-modal-window', 'tag-analytics-window']) {
      expect(win(id).hasAttribute('data-di-season')).toBe(false);
      expect(win(id).getAttribute('style') ?? '').toBe('');
    }
    expect(document.querySelector('.di-season-fall')).toBeNull();
  });

  it('places the pieces the same way on every open', () => {
    applySeasonalBackdrop(season('christmas'), 'dark');
    const first = win('danbooru-grass-modal-window').innerHTML;
    applySeasonalBackdrop(season('christmas'), 'dark');
    expect(win('danbooru-grass-modal-window').innerHTML).toBe(first);
  });

  it('does nothing without the windows', () => {
    document.body.innerHTML = '';
    expect(() => applySeasonalBackdrop(season('sakura'), 'dark')).not.toThrow();
  });
});

describe('seasonBandUrl', () => {
  it.each(
    SEASONS.flatMap(
      s =>
        [
          [s.id, 'light'],
          [s.id, 'dark'],
        ] as const,
    ),
  )('%s %s is an SVG that parses', (id, mode) => {
    const url = seasonBandUrl(id, mode);
    const svg = decodeURIComponent(
      url.slice('url("data:image/svg+xml,'.length, -2),
    );
    const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.documentElement.getAttribute('viewBox')).toBe('680 0 320 118');
    // A quote left raw would end the CSS url("…") early.
    expect(url.slice(5, -2)).not.toContain('"');
  });
});

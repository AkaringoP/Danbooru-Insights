// @vitest-environment jsdom

import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {
  JOIN_DAY,
  SEASONS,
  SITE_DAY,
  type SeasonId,
} from '../../src/core/seasons';
import {
  applySeasonalBackdrop,
  seasonBandUrl,
} from '../../src/ui/seasonal-backdrop';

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
    }
    // The user dashboard's also fall across the middle (below).
    expect(lanes('danbooru-grass-modal-window')).toHaveLength(78);
    expect(lanes('tag-analytics-window')).toHaveLength(39);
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
    expect(lanes('danbooru-grass-modal-window')).toHaveLength(54);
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

  it("lets the user dashboard's pieces fall across the middle too", () => {
    applySeasonalBackdrop(season('christmas'), 'dark');
    const user = [...lanes('danbooru-grass-modal-window')] as HTMLElement[];
    const tag = [...lanes('tag-analytics-window')] as HTMLElement[];
    // 39 in the margins on both; 39 more across the user dashboard.
    expect(tag).toHaveLength(39);
    expect(user).toHaveLength(78);
    const middle = user.slice(39).map(l => l.style.left);
    expect(middle.every(left => left.startsWith('calc('))).toBe(true);
    expect(tag.every(l => !l.style.left.startsWith('calc('))).toBe(true);
    // Spread over the width: slots in order, none at the same place.
    const slots = middle.map(left => Number(/\+ ([\d.]+) \*/.exec(left)![1]));
    expect(slots).toEqual([...slots].sort((x, y) => x - y));
    expect(slots[0]).toBeGreaterThanOrEqual(0);
    expect(slots[slots.length - 1]).toBeLessThanOrEqual(1);
  });

  it('draws the pieces at three distances, the far ones slower', () => {
    applySeasonalBackdrop(season('christmas'), 'dark');
    const user = [...lanes('danbooru-grass-modal-window')] as HTMLElement[];
    const at = (depth: string) =>
      user.filter(lane => lane.classList.contains(`di-season-lane--${depth}`));
    const near = user.filter(lane => lane.className === 'di-season-lane');
    expect(near.length + at('mid').length + at('far').length).toBe(78);
    // About a third each.
    for (const group of [near, at('mid'), at('far')]) {
      expect(group.length).toBeGreaterThan(15);
    }
    const slowest = (group: HTMLElement[]) =>
      Math.max(...group.map(lane => parseFloat(lane.style.animationDuration)));
    expect(slowest(near)).toBeLessThanOrEqual(17);
    expect(slowest(at('far'))).toBeGreaterThan(17);
  });

  it('places the pieces the same way on every open', () => {
    applySeasonalBackdrop(season('christmas'), 'dark');
    const first = win('danbooru-grass-modal-window').innerHTML;
    applySeasonalBackdrop(season('christmas'), 'dark');
    expect(win('danbooru-grass-modal-window').innerHTML).toBe(first);
  });

  it('hangs the flags on a birthday only, with confetti', () => {
    const garland = () =>
      win('danbooru-grass-modal-window').style.getPropertyValue(
        '--di-season-garland',
      );
    applySeasonalBackdrop(JOIN_DAY, 'light');
    expect(win('danbooru-grass-modal-window').dataset.diSeason).toBe('joinday');
    expect(garland()).toMatch(/^url\("data:image\/svg\+xml,/);
    expect(document.querySelector('.di-season-piece--confetti')).not.toBeNull();
    applySeasonalBackdrop(SITE_DAY, 'dark');
    expect(garland()).toMatch(/^url\("data:image\/svg\+xml,/);
    applySeasonalBackdrop(season('christmas'), 'light');
    expect(garland()).toBe('');
    applySeasonalBackdrop(SITE_DAY, 'dark');
    applySeasonalBackdrop(null, 'dark');
    expect(garland()).toBe('');
  });

  it("greets Danbooru's birthday once a year, then laughs", () => {
    localStorage.clear();
    vi.useFakeTimers({now: new Date('2027-05-24T12:00:00Z')});
    const [user, tag] = ['danbooru-grass-modal-window', 'tag-analytics-window'];
    const guest = (id: string) => win(id).dataset.diGuest;
    const art = (id: string) =>
      win(id).style.getPropertyValue('--di-season-art');

    // Made and themed, not opened: nobody has seen it.
    applySeasonalBackdrop(SITE_DAY, 'light');
    expect(guest(user)).toBeUndefined();
    applySeasonalBackdrop(SITE_DAY, 'light', user);
    expect(guest(user)).toBe('woah');
    const first = art(user);
    // A theme change while it is open keeps who is there.
    applySeasonalBackdrop(SITE_DAY, 'dark');
    applySeasonalBackdrop(SITE_DAY, 'light');
    expect(art(user)).toBe(first);
    // The next open, of either dashboard.
    applySeasonalBackdrop(SITE_DAY, 'light', tag);
    expect(guest(tag)).toBe('cheer');
    applySeasonalBackdrop(SITE_DAY, 'light', user);
    expect(guest(user)).toBe('cheer');
    expect(art(user)).not.toBe(first);

    // Another day has no guest; the next year starts over.
    applySeasonalBackdrop(season('christmas'), 'light', user);
    expect(guest(user)).toBeUndefined();
    vi.setSystemTime(new Date('2028-05-24T12:00:00Z'));
    applySeasonalBackdrop(SITE_DAY, 'light', user);
    expect(guest(user)).toBe('woah');
    vi.useRealTimers();
  });

  it('does nothing without the windows', () => {
    document.body.innerHTML = '';
    expect(() => applySeasonalBackdrop(season('sakura'), 'dark')).not.toThrow();
  });
});

describe('seasonBandUrl', () => {
  it.each(
    [...SEASONS, JOIN_DAY, SITE_DAY].flatMap(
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

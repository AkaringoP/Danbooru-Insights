// @vitest-environment jsdom
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createBadges} from '../src/ui/card-badges';
import {closeTapTooltips} from '../src/ui/tap-tooltip';

const reimu = {uploads: 17_964, posts: 104_993, characters: 17};
const draw = (signature = reimu) =>
  createBadges(signature, 'hakurei_reimu', 'Some User');

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

describe('createBadges', () => {
  it('draws a chip for each, in its tier', () => {
    const badges = [...draw()!.children];
    expect(
      badges.map(b => b.querySelector('.di-badge-chip')!.textContent),
    ).toEqual(['Major', '10K+', '10+']);
    expect(badges.map(b => b.className)).toEqual([
      'di-badge di-badge--major',
      'di-badge di-badge--master',
      'di-badge di-badge--silver',
    ]);
  });

  it('gives the exact numbers and the next tier in the note', () => {
    const row = draw()!;
    const notes = [...row.querySelectorAll('.di-badge-note')];
    expect(notes.map(n => n.textContent)).toEqual([
      'Major: 104,993 posts of Hakurei Reimu on Danbooru, 17% of them by Some User.',
      'Master: 17,964 uploads of Hakurei Reimu.',
      'Silver: 17 signature characters (100+ uploads, 10%+ of the posts). Gold from 20.',
    ]);
    // The same for a screen reader, on something a keyboard reaches.
    const badge = row.children[1] as HTMLElement;
    expect(badge.tabIndex).toBe(0);
    expect(badge.getAttribute('aria-label')).toBe(
      '10K+. Master: 17,964 uploads of Hakurei Reimu.',
    );
  });

  it('passes the glint over each badge at times of its own', () => {
    const rounds = [...draw()!.children].map(b => {
      const {style} = b as HTMLElement;
      const at = (name: string) => parseFloat(style.getPropertyValue(name));
      const [round, start] = [at('--di-badge-round'), at('--di-badge-start')];
      expect(round).toBeGreaterThanOrEqual(7);
      expect(round).toBeLessThanOrEqual(11);
      // Under way already, so the first one is not a whole round off.
      expect(start).toBeLessThanOrEqual(0);
      expect(start).toBeGreaterThanOrEqual(-round);
      return `${round} ${start}`;
    });
    expect(new Set(rounds).size).toBe(3);
  });

  it('is left out when no badge is earned', () => {
    expect(draw({uploads: 240, posts: 900, characters: 2})).toBeNull();
  });

  it('opens a note by a tap, one at a time, and closes with the popover', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('hover: none'),
    }));
    const row = draw()!;
    document.body.append(row);
    const [major, master] = [...row.children] as HTMLElement[];
    const open = () =>
      [...row.children].filter(b => b.classList.contains('di-badge--open'));
    major.click();
    expect(open()).toEqual([major]);
    master.click();
    expect(open()).toEqual([master]);
    master.click();
    expect(open()).toEqual([]);
    major.click();
    closeTapTooltips(document.body);
    expect(open()).toEqual([]);
  });
});
